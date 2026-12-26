import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import type { BatchRedisOptions } from '../batch-module.options.js';
import { toError } from '../serialization/to-error.js';
import { addressOf, createClient, type RedisClient, SOCKET_TIMEOUT_MS } from './create-client.js';

const RETRY_MS = 200;

/** This server's two Redis connections, and the names of our Redis keys. */
export class RedisConnections {
  readonly commands: RedisClient;
  /** Only waits for replies. A connection that waits can't do anything else. */
  readonly replies: RedisClient;
  private readonly logger = new Logger(RedisConnections.name);
  private reconnected?: Promise<void>;
  private isClosed = false;

  constructor(
    redis: BatchRedisOptions,
    private readonly prefix = 'nestjs-scaleql',
  ) {
    this.commands = createClient(redis);
    this.replies = createClient(redis, {
      commandTimeout: undefined,
      socketTimeout: SOCKET_TIMEOUT_MS,
      // Waiting commands sent together would also answer together.
      enableAutoPipelining: false,
    });
    const address = addressOf(redis);
    for (const client of [this.commands, this.replies]) {
      client.on(
        'error',
        (error: unknown) => this.logger.error(`Redis at ${address}: ${describe(error)}`),
      );
    }
  }

  /** Throws when Redis stays away, or at once when it refuses the login. */
  async connect(forMs: number): Promise<void> {
    const endAt = performance.now() + forMs;
    await Promise.all([this.commands, this.replies].map(async (client) => {
      for (;;) {
        try {
          await client.ping();
          return;
        } catch (error) {
          if (error instanceof ReplyError || this.isClosed || performance.now() > endAt) throw error;
          await sleep(RETRY_MS);
        }
      }
    }));
  }

  /** Calls back when both connections are there again after one was lost. */
  onReconnect(callback: () => void): void {
    for (const client of [this.commands, this.replies]) {
      client.on('ready', () => {
        if (this.areBothReady) callback();
      });
    }
  }

  /** Then requests can be sent, and answers of other servers arrive. */
  get areBothReady(): boolean {
    return this.isReady && this.replies.status === 'ready';
  }

  get isReady(): boolean {
    return this.commands.status === 'ready';
  }

  /** Waits while the connection is lost, for as long as it takes. */
  async whenReady(): Promise<void> {
    if (this.isReady) return;
    this.reconnected ??= new Promise((resolve) => {
      this.commands.once('ready', () => {
        this.reconnected = undefined;
        resolve();
      });
    });
    await this.reconnected;
  }

  /** Called when the last batch is done, so not by a hook of its own. */
  close(): void {
    this.isClosed = true;
    this.commands.disconnect();
    this.replies.disconnect();
  }

  key(...parts: string[]): string {
    return [this.prefix, ...parts].join(':');
  }
}

/** An address with several IPs fails with an error that has only a code. */
function describe(value: unknown): string {
  const error = toError(value);
  return error.message || ('code' in error ? String(error.code) : error.name);
}

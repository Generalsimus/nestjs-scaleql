import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BATCH_MODULE_OPTIONS,
  type BatchModuleOptions,
} from '../batch-module.options.js';
import { toError } from '../serialization/to-error.js';
import {
  addressOf,
  createClient,
  type RedisClient,
  SOCKET_TIMEOUT_MS,
} from './create-client.js';

/** This server's two Redis connections, and the names of our Redis keys. */
@Injectable()
export class RedisConnections {
  readonly commands: RedisClient;
  /** Only waits for replies. A connection that waits can't do anything else. */
  readonly replies: RedisClient;
  private readonly logger = new Logger(RedisConnections.name);
  private readonly prefix: string;
  private reconnected?: Promise<void>;

  constructor(
    @Inject(BATCH_MODULE_OPTIONS)
    { redis, prefix = 'nestjs-scaleql' }: BatchModuleOptions,
  ) {
    this.prefix = prefix;
    this.commands = createClient(redis);
    this.replies = createClient(redis, {
      commandTimeout: undefined,
      socketTimeout: SOCKET_TIMEOUT_MS,
    });
    const address = addressOf(redis);
    for (const client of [this.commands, this.replies]) {
      client.on('error', (error: unknown) =>
        this.logger.error(`Redis at ${address}: ${describe(error)}`),
      );
    }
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

import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { MemoryTransport } from '../memory/memory-transport.js';
import type { RedisTransport } from '../redis/redis-transport.js';
import { type EncodedRequest, type EnqueueLimits, type EnqueueResult, type Reply, type TakeResult, Transport } from '../storage/transport.js';
import type { Outage } from './outage.js';

/** How long an app that starts waits for Redis before it starts without it. */
const START_MS = 5_000;

/**
 * Uses Redis, and the memory of this server while Redis is away. Only a request
 * that was never sent to Redis goes to the memory, or one that may run twice:
 * another server could have run it already.
 */
export class FallbackTransport extends Transport {
  readonly replyTo: string;
  private readonly logger = new Logger(FallbackTransport.name);
  private readonly memory = new MemoryTransport();

  constructor(
    private readonly redis: RedisTransport,
    private readonly outage: Outage,
  ) {
    super();
    // Replies to this server never leave it, wherever its batch waited.
    this.replyTo = redis.replyTo;
  }

  async connect(onReply: (reply: Reply) => void, onReady: () => void): Promise<void> {
    this.outage.watch((isActive) => {
      if (isActive) {
        this.logger.warn('Redis is away: this server runs its requests alone, without the cache');
        onReady();
      } else {
        this.logger.log('Redis is back');
      }
    });
    this.outage.expect();
    const timer = new AbortController();
    try {
      await Promise.race([
        this.redis.connect(onReply, onReady, Infinity),
        sleep(START_MS, undefined, { signal: timer.signal }),
      ]);
    } finally {
      timer.abort();
    }
  }

  close(): void {
    // Our own disconnect is no outage.
    this.outage.watch(() => {});
    this.memory.close();
    this.redis.close();
  }

  /** Not while it is unclear whether this is an outage. */
  get isReady(): boolean {
    return this.outage.isDecided;
  }

  async enqueue(queue: string, requests: EncodedRequest[], limits: EnqueueLimits): Promise<EnqueueResult> {
    return (this.outage.isActive ? this.memory : this.redis).enqueue(queue, requests, limits);
  }

  /** A batch is taken from where it waits, also when Redis is back meanwhile. */
  async take(queue: string, batchId: string, maxWaitMs: number): Promise<TakeResult> {
    return (this.memory.owns(batchId) ? this.memory : this.redis).take(queue, batchId, maxWaitMs);
  }

  async reply(replyTo: string, replies: Reply[], expireMs: number): Promise<void> {
    await this.redis.reply(replyTo, replies, expireMs);
  }
}

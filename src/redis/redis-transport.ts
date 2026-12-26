import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import { ConnectionLostError, type EncodedRequest, type EnqueueLimits, type EnqueueResult, type Reply, type TakeResult, Transport } from '../storage/transport.js';
import { ENQUEUE, REPLY, TAKE } from './queue-scripts.js';
import { RedisConnections } from './redis-connections.js';

/**
 * Seconds after which Redis answers even without a reply, so a connection that
 * died silently is noticed.
 */
const MAX_BLOCK_SECONDS = 2;

/**
 * How many times the connection waits at once. Redis then has the next one
 * already when a reply arrives, which saves a trip through the network.
 */
const READERS = 8;

const RETRY_MS = 200;

/** How long an app that starts waits for a Redis that isn't there yet. */
const START_MS = 30_000;

/** Moves requests and replies between servers through Redis. */
export class RedisTransport extends Transport {
  private readonly logger = new Logger(RedisTransport.name);
  /** A Redis list. */
  readonly replyTo: string;
  private onReply: (reply: Reply) => void = () => {};
  private isClosed = false;

  constructor(private readonly connections: RedisConnections) {
    super();
    this.replyTo = connections.key('replies', randomUUID());
  }

  /** Waits up to `forMs` for a Redis that starts later than the app. */
  async connect(onReply: (reply: Reply) => void, onReady: () => void, forMs = START_MS): Promise<void> {
    this.onReply = onReply;
    this.connections.onReconnect(onReady);
    await this.connections.connect(forMs);
    for (let reader = 0; reader < READERS; reader++) void this.readReplies();
  }

  close(): void {
    this.isClosed = true;
    this.connections.close();
  }

  get isReady(): boolean {
    return this.connections.isReady;
  }

  async enqueue(queue: string, requests: EncodedRequest[], limits: EnqueueLimits): Promise<EnqueueResult> {
    const place = this.queueKey(queue);
    const sent = ENQUEUE.run(
      this.connections.commands,
      place,
      limits.maxBatchWeight,
      limits.expireMs,
      ...requests.flatMap(({ weight, message }) => [weight, message]),
    );
    const [fullBatches, batchId, isFirst] = (await sent.catch((cause) => {
      // Otherwise Redis answered, so the requests are not in the queue.
      if (cause instanceof ReplyError) throw cause;
      throw new ConnectionLostError(`${queue}: lost the connection to Redis, the request may still have run`, { cause });
    })) as [string[][], string, number];
    return {
      fullBatches: fullBatches.map((messages) => this.decodeRequests(messages)),
      waiting: batchId ? { batchId, isFirst: isFirst === 1, place } : undefined,
    };
  }

  async take(queue: string, batchId: string, maxWaitMs: number): Promise<TakeResult> {
    // Looks again later. Waiting here would keep a server from stopping.
    if (!this.connections.isReady) return { requests: [], remainingMs: RETRY_MS };
    const [requests, remainingMs] = (await TAKE.run(
      this.connections.commands,
      this.queueKey(queue),
      batchId,
      maxWaitMs,
    )) as [string[], number];
    return { requests: this.decodeRequests(requests), remainingMs };
  }

  /**
   * Tries until it works, or until nobody waits for it any more. A reply that
   * arrives twice does no harm.
   */
  async reply(replyTo: string, replies: Reply[], expireMs: number): Promise<void> {
    if (replyTo === this.replyTo) {
      replies.forEach(this.onReply);
      return;
    }
    const message = JSON.stringify(replies);
    const endAt = performance.now() + expireMs;
    for (;;) {
      await this.connections.whenReady();
      try {
        await REPLY.run(this.connections.commands, replyTo, message, expireMs);
        return;
      } catch (error) {
        if (this.isClosed || performance.now() > endAt) throw error;
        await sleep(RETRY_MS);
      }
    }
  }

  private async readReplies(): Promise<void> {
    while (!this.isClosed) {
      try {
        const entry = await this.connections.replies.blpop(
          this.replyTo,
          MAX_BLOCK_SECONDS,
        );
        if (entry) this.receive(entry[1]);
      } catch (error) {
        if (this.isClosed) return;
        // A lost connection is logged by RedisConnections.
        if (error instanceof ReplyError) {
          this.logger.error(`Can't read the replies: ${error}`);
        }
        await sleep(RETRY_MS);
      }
    }
  }

  private receive(message: string): void {
    const replies: Reply[] = JSON.parse(message);
    replies.forEach(this.onReply);
  }

  private queueKey(queue: string): string {
    return this.connections.key('queue', queue);
  }
}

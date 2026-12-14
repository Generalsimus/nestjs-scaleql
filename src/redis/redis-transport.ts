import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import { type EncodedRequest, type EnqueueLimits, type EnqueueResult, type Reply, type TakeResult, Transport } from '../storage/transport.js';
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
const REPLY_ATTEMPTS = 5;

/** Moves requests and replies between servers through Redis. */
export class RedisTransport extends Transport {
  private readonly logger = new Logger(RedisTransport.name);
  /** A Redis list. */
  protected readonly replyTo: string;
  private onReply: (reply: Reply) => void = () => {};
  private isClosed = false;

  constructor(private readonly connections: RedisConnections) {
    super();
    this.replyTo = connections.key('replies', randomUUID());
  }

  /** Waits for a Redis that starts later than the app. */
  async connect(onReply: (reply: Reply) => void): Promise<void> {
    this.onReply = onReply;
    const { commands, replies } = this.connections;
    await Promise.all([commands.ping(), replies.ping()]);
    for (let reader = 0; reader < READERS; reader++) void this.readReplies();
  }

  close(): void {
    this.isClosed = true;
    this.connections.close();
  }

  async whenReady(): Promise<void> {
    await this.connections.whenReady();
  }

  async enqueue(queue: string, requests: EncodedRequest[], limits: EnqueueLimits): Promise<EnqueueResult> {
    const [fullBatches, batchId, isFirst] = (await ENQUEUE.run(
      this.connections.commands,
      this.queueKey(queue),
      limits.maxBatchWeight,
      limits.expireMs,
      ...requests.flatMap(({ weight, message }) => [weight, message]),
    )) as [string[][], string, number];
    return {
      fullBatches: fullBatches.map((messages) => this.decodeRequests(messages)),
      waiting: batchId ? { batchId, isFirst: isFirst === 1 } : undefined,
    };
  }

  async take(queue: string, batchId: string, maxWaitMs: number): Promise<TakeResult> {
    const [requests, remainingMs] = (await TAKE.run(
      this.connections.commands,
      this.queueKey(queue),
      batchId,
      maxWaitMs,
    )) as [string[], number];
    return { requests: this.decodeRequests(requests), remainingMs };
  }

  /** Tries again when the connection is lost: a reply that arrives twice does no harm. */
  async reply(replyTo: string, replies: Reply[], expireMs: number): Promise<void> {
    if (replyTo === this.replyTo) {
      replies.forEach(this.onReply);
      return;
    }
    const message = JSON.stringify(replies);
    for (let attempt = 1; ; attempt++) {
      try {
        await REPLY.run(this.connections.commands, replyTo, message, expireMs);
        return;
      } catch (error) {
        if (attempt === REPLY_ATTEMPTS || this.isClosed) throw error;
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

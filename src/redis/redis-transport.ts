import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import type { BatchUser } from '../batch.types.js';
import { decode, encode } from '../serialization/codec.js';
import { ENQUEUE, REPLY, TAKE } from './queue-scripts.js';
import { RedisConnections } from './redis-connections.js';

/** A request waiting in a Redis queue. */
export interface QueuedRequest {
  /** Tells the server in `replyTo` which waiting client to answer. */
  id: number;
  /** What the method sees. Requests with the same key run once. */
  key: string;
  args: unknown;
  user: BatchUser | null;
  /** 0 when the response is not cached. */
  cacheTtlMs: number;
  /** The span that waits for the answer, in an app with tracing. */
  trace?: string;
  /** Redis list of the server that is holding the client's request. */
  replyTo: string;
}

/** The same result for one or more requests of a server. */
export interface Reply {
  ids: number[];
  /** The encoded result. */
  message: string;
  /** The span of the batch, in an app with tracing. */
  trace?: string;
}

/** A request, ready to be queued. */
export interface EncodedRequest {
  id: number;
  /** At least 1, so the number of requests in a batch is limited too. */
  weight: number;
  message: string;
}

export interface EnqueueResult {
  fullBatches: QueuedRequest[][];
  /** The batch in which the last request waits. */
  waiting?: { batchId: string; isFirst: boolean };
}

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

/** Moves requests and replies between servers. */
@Injectable()
export class RedisTransport {
  private readonly logger = new Logger(RedisTransport.name);
  private readonly replyList: string;
  private onReply: (reply: Reply) => void = () => {};
  private isClosed = false;

  constructor(
    @Inject(RedisConnections) private readonly connections: RedisConnections,
  ) {
    this.replyList = connections.key('replies', randomUUID());
  }

  /**
   * Connects and calls `onReply` for every reply to this server's requests.
   * Waits for a Redis that starts later than the app.
   */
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

  /** Resolves when requests can be sent. */
  async whenReady(): Promise<void> {
    await this.connections.whenReady();
  }

  /** Adds requests. Returns the batches they filled and where the last waits. */
  async enqueue(
    queue: string,
    requests: EncodedRequest[],
    limits: { maxBatchWeight: number; expireMs: number },
  ): Promise<EnqueueResult> {
    const [fullBatches, batchId, isFirst] = (await ENQUEUE.run(
      this.connections.commands,
      this.queueKey(queue),
      limits.maxBatchWeight,
      limits.expireMs,
      ...requests.flatMap(({ weight, message }) => [weight, message]),
    )) as [string[][], string, number];
    return {
      fullBatches: fullBatches.map(decodeRequests),
      waiting: batchId ? { batchId, isFirst: isFirst === 1 } : undefined,
    };
  }

  /**
   * Takes the waiting batch if it is `batchId` or older than `maxWaitMs`. A
   * younger one stays, with `remainingMs` left.
   */
  async take(
    queue: string,
    batchId: string,
    maxWaitMs: number,
  ): Promise<{ requests: QueuedRequest[]; remainingMs: number }> {
    const [requests, remainingMs] = (await TAKE.run(
      this.connections.commands,
      this.queueKey(queue),
      batchId,
      maxWaitMs,
    )) as [string[], number];
    return { requests: decodeRequests(requests), remainingMs };
  }

  /**
   * Sends the replies to a server, which has `expireMs` to fetch them. Tries
   * again when the connection is lost: a reply that arrives twice does no harm.
   */
  async reply(
    replyTo: string,
    replies: Reply[],
    expireMs: number,
  ): Promise<void> {
    if (replyTo === this.replyList) {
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
          this.replyList,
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

  /** Throws when the request has something that can't be stored. */
  encodeRequest(
    queue: string,
    request: Omit<QueuedRequest, 'replyTo'>,
  ): string {
    try {
      return encode({
        ...request,
        replyTo: this.replyList,
      } satisfies QueuedRequest);
    } catch (cause) {
      throw new Error(
        `${queue}: the arguments or the user can't be stored in Redis`,
        { cause },
      );
    }
  }
}

function decodeRequests(messages: string[]): QueuedRequest[] {
  return messages.map((message) => decode<QueuedRequest>(message));
}

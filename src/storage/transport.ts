import type { BatchUser } from '../batch.types.js';
import { decode, encode } from '../serialization/codec.js';
import type { TraceContext } from '../tracing/trace-context.js';

/** A request waiting in a queue. */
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
  trace?: TraceContext;
  /** The server that is holding the client's request. */
  replyTo: string;
}

/** The same result for one or more requests of a server. */
export interface Reply {
  ids: number[];
  /** The encoded result. */
  message: string;
  /** The span of the batch, in an app with tracing. */
  trace?: TraceContext;
}

/** A request, ready to be queued. */
export interface EncodedRequest {
  id: number;
  /** At least 1, so the number of requests in a batch is limited too. */
  weight: number;
  message: string;
}

export interface EnqueueLimits {
  maxBatchWeight: number;
  /** How long a queue is kept when no server takes it. */
  expireMs: number;
}

export interface EnqueueResult {
  fullBatches: QueuedRequest[][];
  /** The batch in which the last request waits. */
  waiting?: WaitingBatch;
}

export interface WaitingBatch {
  batchId: string;
  isFirst: boolean;
  /** Where it waits. One place holds one batch at a time. */
  place: string;
}

export interface TakeResult {
  requests: QueuedRequest[];
  /** How long a batch that was left there still has to wait. */
  remainingMs: number;
}

/** Nobody knows whether the request arrived, so it may still run. */
export class ConnectionLostError extends Error {}

/** Holds the queues, and moves requests and replies between servers. */
export abstract class Transport {
  /** Where the replies to this server's requests go. */
  abstract readonly replyTo: string;

  /**
   * Calls `onReply` for every reply to this server's requests, and `onReady` when
   * requests can be sent again. Those that were sent before it can be lost.
   */
  abstract connect(onReply: (reply: Reply) => void, onReady: () => void): Promise<void>;

  abstract close(): void;

  /** Whether requests can be sent now. */
  abstract get isReady(): boolean;

  /** Adds requests. Throws a ConnectionLostError if they may be lost. Returns the batches they filled and where the last waits. */
  abstract enqueue(queue: string, requests: EncodedRequest[], limits: EnqueueLimits): Promise<EnqueueResult>;

  /** Takes the waiting batch if it is `batchId` or older than `maxWaitMs`. */
  abstract take(queue: string, batchId: string, maxWaitMs: number): Promise<TakeResult>;

  /** Sends the replies to a server, which has `expireMs` to fetch them. */
  abstract reply(replyTo: string, replies: Reply[], expireMs: number): Promise<void>;

  /** Throws when the request has something that can't be stored. */
  encodeRequest(queue: string, request: Omit<QueuedRequest, 'replyTo'>): string {
    try {
      return encode({ ...request, replyTo: this.replyTo } satisfies QueuedRequest);
    } catch (cause) {
      throw new Error(`${queue}: the arguments or the user can't be stored`, { cause });
    }
  }

  protected decodeRequests(messages: string[]): QueuedRequest[] {
    return messages.map((message) => decode<QueuedRequest>(message));
  }
}

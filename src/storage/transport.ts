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
  waiting?: { batchId: string; isFirst: boolean };
}

export interface TakeResult {
  requests: QueuedRequest[];
  /** How long a batch that was left there still has to wait. */
  remainingMs: number;
}

/** Holds the queues, and moves requests and replies between servers. */
export abstract class Transport {
  /** Where the replies to this server's requests go. */
  protected abstract readonly replyTo: string;

  /** Calls `onReply` for every reply to this server's requests. */
  abstract connect(onReply: (reply: Reply) => void): Promise<void>;

  abstract close(): void;

  /** Resolves when requests can be sent. */
  abstract whenReady(): Promise<void>;

  /** Adds requests. Returns the batches they filled and where the last waits. */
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

import { Logger } from '@nestjs/common';
import { type EncodedRequest, type EnqueueLimits, type EnqueueResult, type Reply, type TakeResult, Transport } from '../storage/transport.js';

interface WaitingBatch {
  id: string;
  weight: number;
  messages: string[];
}

/**
 * Holds the queues of this server, for an app without Redis. Requests are encoded
 * here too, so the method gets the same data as with Redis.
 */
export class MemoryTransport extends Transport {
  protected readonly replyTo = 'memory';
  private readonly logger = new Logger(MemoryTransport.name);
  /** The batch that waits in each queue. */
  private readonly waiting = new Map<string, WaitingBatch>();
  private lastBatchId = 0;
  private onReply: (reply: Reply) => void = () => {};

  async connect(onReply: (reply: Reply) => void): Promise<void> {
    this.onReply = onReply;
    this.logger.log('Runs without Redis: batches and cache are not shared with other servers');
  }

  close(): void {
    this.waiting.clear();
  }

  async whenReady(): Promise<void> {}

  async enqueue(queue: string, requests: EncodedRequest[], { maxBatchWeight }: EnqueueLimits): Promise<EnqueueResult> {
    const earlier = this.waiting.get(queue);
    const full: WaitingBatch[] = [];
    let batch = earlier;
    for (const { weight, message } of requests) {
      if (batch && batch.weight + weight > maxBatchWeight) {
        full.push(batch);
        batch = undefined;
      }
      batch ??= { id: `${++this.lastBatchId}`, weight: 0, messages: [] };
      batch.messages.push(message);
      batch.weight += weight;
      if (batch.weight >= maxBatchWeight) {
        full.push(batch);
        batch = undefined;
      }
    }

    if (batch) this.waiting.set(queue, batch);
    else this.waiting.delete(queue);
    return {
      fullBatches: full.map(({ messages }) => this.decodeRequests(messages)),
      waiting: batch && { batchId: batch.id, isFirst: batch !== earlier },
    };
  }

  /** Every batch has its own timer here, so a younger one is left alone. */
  async take(queue: string, batchId: string): Promise<TakeResult> {
    const batch = this.waiting.get(queue);
    if (batch?.id !== batchId) return { requests: [], remainingMs: 0 };
    this.waiting.delete(queue);
    return { requests: this.decodeRequests(batch.messages), remainingMs: 0 };
  }

  async reply(_replyTo: string, replies: Reply[]): Promise<void> {
    replies.forEach(this.onReply);
  }
}

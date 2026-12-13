import { setTimeout as sleep } from 'node:timers/promises';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { assertWholeNumber } from '../assert-whole-number.js';
import {
  BATCH_MODULE_OPTIONS,
  type BatchModuleOptions,
} from '../batch-module.options.js';
import { responseNamespace } from '../caching/namespaces.js';
import { RedisCache } from '../redis/redis-cache.js';
import {
  type EncodedRequest,
  type QueuedRequest,
  RedisTransport,
} from '../redis/redis-transport.js';
import { decodeResult } from '../serialization/result.js';
import { toError } from '../serialization/to-error.js';
import { Tracing } from '../tracing/tracing.service.js';
import type { Batch } from './batch-definition.js';
import { BatchRunner } from './batch-runner.service.js';
import { BACKUP_MS, FlushTimers } from './flush-timers.js';
import { Outbox } from './outbox.js';
import { PendingRequests } from './pending-requests.js';
import { RunningWork } from './running-work.js';

export const DEFAULT_TIMEOUT_MS = 30_000;

/** One client's request, before it is queued. */
export type ClientRequest = Omit<QueuedRequest, 'id' | 'replyTo' | 'trace'>;

/** Decides when a batch runs: when it is full or its time is up. */
@Injectable()
export class BatchService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(BatchService.name);
  private readonly pending = new PendingRequests();
  private readonly outbox = new Outbox<EncodedRequest>();
  private readonly timers = new FlushTimers();
  private readonly work = new RunningWork();
  private readonly timeoutMs: number;
  private isStopping = false;

  constructor(
    @Inject(RedisTransport) private readonly transport: RedisTransport,
    @Inject(RedisCache) private readonly cache: RedisCache,
    @Inject(BatchRunner) private readonly runner: BatchRunner,
    @Inject(Tracing) private readonly tracing: Tracing,
    @Inject(BATCH_MODULE_OPTIONS)
    { timeoutMs = DEFAULT_TIMEOUT_MS }: BatchModuleOptions,
  ) {
    this.timeoutMs = timeoutMs;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.transport.connect(({ ids, message, trace }) => {
        // Decoded for each client, so none can change the data of another.
        for (const id of ids) {
          this.pending.settle(id, decodeResult(message), trace);
        }
      });
    } catch (error) {
      this.transport.close();
      throw error;
    }
  }

  /** Finishes what runs here first: clients of other servers wait for it. */
  async onApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    this.timers.clear();
    await Promise.race([
      this.work.finish(),
      sleep(this.timeoutMs, undefined, { ref: false }),
    ]);
    this.pending.rejectAll(new Error('The server is shutting down'));
    this.transport.close();
  }

  /** Resolves with the cached answer, or else the one from the next batch. */
  async run(batch: Batch, request: ClientRequest): Promise<unknown> {
    if (request.cacheTtlMs > 0) {
      const cached = await this.cache.read(
        responseNamespace(batch.name),
        [request.key],
        decodeResult,
      );
      const result = cached.get(request.key);
      if (result?.error) throw result.error;
      if (result) return result.data;
    }

    const lifetimeMs = this.toLifetimeMs(batch);
    const wait = this.tracing.startWait(batch.name);
    const { id, result } = this.pending.add(
      lifetimeMs,
      `${batch.name}: no batch result after ${lifetimeMs} ms`,
      wait,
    );
    try {
      const encoded = this.encode(batch, {
        ...request,
        id,
        trace: wait?.trace,
      });
      this.outbox.add(
        batch.name,
        encoded,
        (requests) => void this.send(batch, requests),
      );
    } catch (error) {
      this.pending.settle(id, { error: toError(error) });
    }
    return result;
  }

  private toLifetimeMs({ maxWaitMs }: Batch): number {
    return maxWaitMs + this.timeoutMs;
  }

  private encode(
    { name, weight }: Batch,
    request: Omit<QueuedRequest, 'replyTo'>,
  ): EncodedRequest {
    const ownWeight = weight(request.args);
    assertWholeNumber(`${name}: weight`, ownWeight, 0);
    return {
      id: request.id,
      weight: Math.max(ownWeight, 1),
      message: this.transport.encodeRequest(name, request),
    };
  }

  private async send(batch: Batch, requests: EncodedRequest[]): Promise<void> {
    await this.transport.whenReady();
    // While Redis was away, clients got an error and may have tried again.
    const waiting = requests.filter(({ id }) => this.pending.has(id));
    if (waiting.length > 0) this.work.add(this.enqueue(batch, waiting));
  }

  private async enqueue(
    batch: Batch,
    requests: EncodedRequest[],
  ): Promise<void> {
    const { name, maxWaitMs, maxBatchWeight } = batch;
    try {
      const { fullBatches, waiting } = await this.transport.enqueue(
        name,
        requests,
        { maxBatchWeight, expireMs: this.toLifetimeMs(batch) },
      );
      for (const full of fullBatches) this.execute(batch, full);
      if (!waiting) return;

      const flush = () => this.work.add(this.flush(batch, waiting.batchId));
      // The server that started the batch runs it. The others only make sure
      // that it runs if that server goes away.
      if (waiting.isFirst) this.timers.set(name, maxWaitMs, flush);
      else this.timers.setIfNone(name, maxWaitMs + BACKUP_MS, flush);
    } catch (cause) {
      const error = toError(cause);
      for (const { id } of requests) this.pending.settle(id, { error });
    }
  }

  private async flush(batch: Batch, batchId: string): Promise<void> {
    const { name, maxWaitMs } = batch;
    let nextMs = 0;
    try {
      const { requests, remainingMs } = await this.transport.take(
        name,
        batchId,
        maxWaitMs,
      );
      if (requests.length > 0) this.execute(batch, requests);
      nextMs = remainingMs;
    } catch (error) {
      if (this.isStopping) return;
      this.logger.error(`${name}: can't take the batch: ${error}`);
      // The batch still waits in Redis, if its clients do.
      if (this.pending.size > 0) nextMs = BACKUP_MS;
    }
    if (nextMs > 0) {
      this.timers.setIfNone(name, nextMs + BACKUP_MS, () =>
        this.work.add(this.flush(batch, batchId)),
      );
    }
  }

  private execute(batch: Batch, requests: QueuedRequest[]): void {
    this.work.add(this.runner.run(batch, requests, this.toLifetimeMs(batch)));
  }
}

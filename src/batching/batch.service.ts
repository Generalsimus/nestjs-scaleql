import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { assertWholeNumber } from '../assert-whole-number.js';
import { BATCH_MODULE_OPTIONS, type BatchModuleOptions, DEFAULT_TIMEOUT_MS } from '../batch-module.options.js';
import { responseNamespace } from '../caching/namespaces.js';
import { decodeResult } from '../serialization/result.js';
import { toError } from '../serialization/to-error.js';
import { CacheStore } from '../storage/cache-store.js';
import { ConnectionLostError, type EncodedRequest, type QueuedRequest, Transport, type WaitingBatch } from '../storage/transport.js';
import { Tracing } from '../tracing/tracing.service.js';
import type { Batch } from './batch-definition.js';
import { BatchRunner } from './batch-runner.service.js';
import { BACKUP_MS, FlushTimers } from './flush-timers.js';
import { Outbox } from './outbox.js';
import { PendingRequests } from './pending-requests.js';
import { RunningWork } from './running-work.js';

/** The wait before a query is sent again. */
const RETRY_MS = 200;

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
    @Inject(Transport) private readonly transport: Transport,
    @Inject(CacheStore) private readonly cache: CacheStore,
    @Inject(BatchRunner) private readonly runner: BatchRunner,
    @Inject(Tracing) private readonly tracing: Tracing,
    @Inject(BATCH_MODULE_OPTIONS)
    { timeoutMs = DEFAULT_TIMEOUT_MS }: BatchModuleOptions,
  ) {
    this.timeoutMs = timeoutMs;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.transport.connect(
        ({ ids, message, trace }) => {
          // Decoded for each client, so none can change the data of another.
          for (const id of ids) {
            this.pending.settle(id, decodeResult(message), trace);
          }
        },
        () => this.pending.askAllAgain(),
      );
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
      this.addToOutbox(batch, encoded);
    } catch (error) {
      this.pending.settle(id, { error: toError(error) });
    }
    return result;
  }

  private addToOutbox(batch: Batch, request: EncodedRequest): void {
    this.outbox.add(
      batch.name,
      request,
      (requests) => this.send(batch, requests),
    );
  }

  private toLifetimeMs({ maxWaitMs }: Batch): number {
    return maxWaitMs + this.timeoutMs;
  }

  private encode({ name, weight }: Batch, request: Omit<QueuedRequest, 'replyTo'>): EncodedRequest {
    const ownWeight = weight(request.args);
    assertWholeNumber(`${name}: weight`, ownWeight, 0);
    return {
      id: request.id,
      weight: Math.max(ownWeight, 1),
      message: this.transport.encodeRequest(name, request),
    };
  }

  private send(batch: Batch, requests: EncodedRequest[]): void {
    // The others got an error already, and may have tried again.
    const waiting = requests.filter(({ id }) => this.pending.has(id));
    if (waiting.length === 0) return;
    if (this.transport.isReady) {
      this.work.add(this.enqueue(batch, waiting));
      return;
    }
    for (const request of waiting) {
      this.pending.setAskAgain(request.id, () => this.addToOutbox(batch, request));
    }
  }

  private async enqueue(batch: Batch, requests: EncodedRequest[]): Promise<void> {
    const { name, maxWaitMs, maxBatchWeight, repeatable } = batch;
    const repeats = (repeatable ? requests : []).map((request) => ({
      id: request.id,
      askAgain: () => this.addToOutbox(batch, request),
    }));
    // Before it is sent: it can take long until a lost connection is an error.
    for (const { id, askAgain } of repeats) this.pending.setAskAgain(id, askAgain);
    try {
      const { fullBatches, waiting } = await this.transport.enqueue(
        name,
        requests,
        { maxBatchWeight, expireMs: this.toLifetimeMs(batch) },
      );
      for (const full of fullBatches) this.execute(batch, full);
      if (!waiting) return;

      const flush = () => this.work.add(this.flush(batch, waiting));
      // The server that started the batch runs it. The others only make sure
      // that it runs if that server goes away.
      if (waiting.isFirst) this.timers.set(waiting.place, maxWaitMs, flush);
      else this.timers.setIfNone(waiting.place, maxWaitMs + BACKUP_MS, flush);
    } catch (cause) {
      if (repeatable && cause instanceof ConnectionLostError) {
        setTimeout(() => {
          for (const { id, askAgain } of repeats) this.pending.askAgain(id, askAgain);
        }, RETRY_MS);
        return;
      }
      const error = toError(cause);
      for (const { id } of requests) this.pending.settle(id, { error });
    }
  }

  private async flush(batch: Batch, waiting: WaitingBatch): Promise<void> {
    const { name, maxWaitMs } = batch;
    let nextMs = 0;
    try {
      const { requests, remainingMs } = await this.transport.take(
        name,
        waiting.batchId,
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
    if (nextMs > 0 && !this.isStopping) {
      this.timers.setIfNone(
        waiting.place,
        nextMs + BACKUP_MS,
        () => this.work.add(this.flush(batch, waiting)),
      );
    }
  }

  private execute(batch: Batch, requests: QueuedRequest[]): void {
    this.work.add(this.runner.run(batch, requests, this.toLifetimeMs(batch)));
  }
}

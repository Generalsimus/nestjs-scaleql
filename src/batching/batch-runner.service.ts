import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BATCH_MODULE_OPTIONS,
  type BatchModuleOptions,
} from '../batch-module.options.js';
import type { BatchErrorTtlFunction } from '../batch.types.js';
import { responseNamespace } from '../caching/namespaces.js';
import { RedisCache } from '../redis/redis-cache.js';
import {
  type QueuedRequest,
  RedisTransport,
  type Reply,
} from '../redis/redis-transport.js';
import { toError } from '../serialization/to-error.js';
import { Tracing } from '../tracing/tracing.service.js';
import { type Answer, toAnswer } from './answers.js';
import type { Batch } from './batch-definition.js';
import { executeBatch, mergeByKey } from './execute-batch.js';

/** Runs a batch, caches its answers and sends them to the waiting servers. */
@Injectable()
export class BatchRunner {
  private readonly logger = new Logger(BatchRunner.name);
  private readonly errorTtlMs: BatchErrorTtlFunction;

  constructor(
    @Inject(RedisTransport) private readonly transport: RedisTransport,
    @Inject(RedisCache) private readonly cache: RedisCache,
    @Inject(Tracing) private readonly tracing: Tracing,
    @Inject(BATCH_MODULE_OPTIONS) { errorTtlMs = 0 }: BatchModuleOptions,
  ) {
    this.errorTtlMs =
      typeof errorTtlMs === 'function' ? errorTtlMs : () => errorTtlMs;
  }

  /** Never fails. The servers have `expireMs` to fetch their answers. */
  async run(
    batch: Batch,
    requests: QueuedRequest[],
    expireMs: number,
  ): Promise<void> {
    const { name, method, hook } = batch;
    try {
      const afterRun = hook?.(requests);
      const { results, trace } = await this.tracing.runBatch(
        name,
        requests,
        () => executeBatch(name, requests, method, this.logger),
      );

      const answers = new Map<string, Answer>();
      const errorTtlMs = batch.errorTtlMs ?? this.errorTtlMs;
      for (const { key, cacheTtlMs } of mergeByKey(requests).values()) {
        const result = results.get(key) ?? {};
        answers.set(
          key,
          toAnswer(name, result, cacheTtlMs, errorTtlMs, this.logger),
        );
      }
      // Before the clients get their answers, so their next request finds them.
      await this.cacheAnswers(name, answers);
      await afterRun?.(results);

      await Promise.all(
        [...toReplies(requests, answers, trace)].map(([server, replies]) =>
          this.transport.reply(server, [...replies.values()], expireMs),
        ),
      );
    } catch (error) {
      this.logger.error(
        `${name}: can't send the results: ${toError(error).message}`,
      );
    }
  }

  private async cacheAnswers(
    name: string,
    answers: Map<string, Answer>,
  ): Promise<void> {
    const entries = [...answers]
      .filter(([, { ttlMs }]) => ttlMs > 0)
      .map(([key, answer]) => ({ key, ...answer }));
    await this.cache.write(responseNamespace(name), entries);
  }
}

/** Groups the answers by server, so each gets an answer only once. */
function toReplies(
  requests: QueuedRequest[],
  answers: Map<string, Answer>,
  trace: string | undefined,
): Map<string, Map<string, Reply>> {
  const servers = new Map<string, Map<string, Reply>>();
  for (const { id, key, replyTo } of requests) {
    const replies = servers.get(replyTo) ?? new Map<string, Reply>();
    servers.set(replyTo, replies);
    const reply = replies.get(key);
    const { message } = answers.get(key)!;
    if (reply) reply.ids.push(id);
    else replies.set(key, { ids: [id], message, trace });
  }
  return servers;
}

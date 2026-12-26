import type { FactoryProvider, ModuleMetadata } from '@nestjs/common';
import type { RedisOptions } from 'ioredis';
import type { BatchErrorTtlFunction, BatchUser } from './batch.types.js';

/**
 * All ioredis settings, plus `url`. Left out are those the package has to
 * control itself; the start of the Redis keys is the `prefix` of the
 * module instead.
 */
export type BatchRedisOptions = Omit<RedisOptions, 'keyPrefix' | 'lazyConnect' | 'autoResendUnfulfilledCommands' | 'autoResubscribe' | 'monitor' | 'stringNumbers'> & {
  /**
   * For example `redis://user:password@localhost:6379`. What the URL contains
   * wins over the same setting next to it, such as `host` or `password`.
   */
  url?: string;

  /**
   * Set it to true when Redis is a cluster, such as AWS ElastiCache with cluster
   * mode or Serverless. The URL is then the address of the cluster. Default:
   * false.
   */
  cluster?: boolean;
};

export interface BatchModuleOptions {
  /**
   * How to connect to Redis, e.g. `{ url: 'redis://localhost:6379' }`. With
   * `false`, batches and cache are kept in the memory of this server. Use that
   * only when the app runs on one server: others don't see them.
   */
  redis: BatchRedisOptions | false;

  /**
   * With true, requests also run while Redis is away: each server then runs its
   * own batches in memory, without the cache. The database gets more work. Not
   * used with `redis: false`. Default: false, requests wait for Redis.
   *
   * @see https://generalsimus.github.io/nestjs-scaleql/guide/outages
   */
  fallback?: boolean;

  /**
   * Start of every Redis key. Give each app its own when several apps share one
   * Redis, or they could take each other's requests. Default: `nestjs-scaleql`.
   */
  prefix?: string;

  /**
   * Milliseconds a request waits for its result, after `maxWaitMs`, before it
   * fails. Default: 30000.
   */
  timeoutMs?: number;

  /**
   * Milliseconds to keep an error that a query returned as `{ key, error }`, so
   * the same request doesn't reach the database again. Counts for every query
   * that caches responses with `cacheTtlMs`, unless it has its own `errorTtlMs`.
   * Errors that a method throws are never cached. Default: 0, no cache.
   */
  errorTtlMs?: number | BatchErrorTtlFunction;

  /**
   * Returns the logged-in user from the GraphQL context, or nothing for a guest,
   * e.g. `({ req }) => req.user`. Runs after the guards. Users don't share
   * batched or cached data, except in queries whose own `key` allows it.
   */
  user?: (graphqlContext: any) => BatchUser | null | undefined;
}

/** The options, returned by a function that can use other providers. */
export interface BatchModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  /** What `useFactory` gets as its arguments. */
  inject?: FactoryProvider['inject'];
  useFactory: (...dependencies: any[]) => BatchModuleOptions | Promise<BatchModuleOptions>;
}

export const BATCH_MODULE_OPTIONS = Symbol('BATCH_MODULE_OPTIONS');

/** Of `timeoutMs`. */
export const DEFAULT_TIMEOUT_MS = 30_000;

import { assertWholeNumber, MAX_TIMER_MS } from './assert-whole-number.js';
import type { BatchModuleOptions } from './batch-module.options.js';

/** Fails at startup for options that would only cause trouble later. */
export function checkModuleOptions(options: BatchModuleOptions): BatchModuleOptions {
  const { redis, timeoutMs, errorTtlMs } = options;
  // Never memory by accident: several servers would silently share nothing.
  if (!redis && redis !== false) {
    throw new Error('BatchModule: `redis` is missing. To run without Redis, on one server, set it to false');
  }
  // Otherwise an env variable that isn't set would mean localhost.
  if (redis && 'url' in redis && !isRedisUrl(redis.url)) {
    throw new Error('BatchModule: `redis.url` must look like redis://localhost:6379, or rediss:// for TLS');
  }
  if (timeoutMs !== undefined) {
    assertWholeNumber('BatchModule: timeoutMs', timeoutMs, 1, MAX_TIMER_MS);
  }
  if (typeof errorTtlMs === 'number') {
    assertWholeNumber('BatchModule: errorTtlMs', errorTtlMs, 0);
  }
  return options;
}

function isRedisUrl(url: string | undefined): boolean {
  return !!url && /^rediss?:\/\//.test(url) && URL.canParse(url);
}

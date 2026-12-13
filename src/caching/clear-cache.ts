import { CacheCleaner } from './cache-cleaner.service.js';

/** Any key function. What it needs is checked when it is passed on. */
type AnyKeyFunction = (...input: never[]) => string;

/**
 * Clears one cached response or item before its time is up, in every query that
 * caches with this function: as `itemCache.key`, or as `key` together with
 * `ttlMs`. Pass what the function needs, e.g. `clearCache(bookKey, 1)`.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/clear-cache
 */
export async function clearCache<TKey extends AnyKeyFunction>(
  toKey: TKey,
  ...input: Parameters<TKey>
): Promise<void> {
  await clearCacheMany(toKey, [input]);
}

/**
 * Clears many entries at once. Each input is a list of what the
 * function needs, e.g. `clearCacheMany(bookKey, [[1], [2]])`.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/clear-cache
 */
export async function clearCacheMany<TKey extends AnyKeyFunction>(
  toKey: TKey,
  inputs: Parameters<TKey>[],
): Promise<void> {
  if (CacheCleaner.running.size === 0) {
    throw new Error(
      "Can't clear the cache: no app with BatchModule is running",
    );
  }
  // Normally one app. Tests can run several in one process.
  const cleaners = [...CacheCleaner.running].filter((cleaner) =>
    cleaner.has(toKey),
  );
  if (cleaners.length === 0) {
    throw new Error(
      "Can't clear the cache: no cached query uses this key function. Pass the same function that the query has as `itemCache.key`, or as `key` together with `ttlMs`",
    );
  }

  const keys = inputs.map((input) => toKey(...input));
  if (keys.length === 0) return;
  await Promise.all(cleaners.map((cleaner) => cleaner.clear(toKey, keys)));
}

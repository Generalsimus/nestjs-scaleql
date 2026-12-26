export interface CacheEntry {
  key: string;
  /** The encoded value. */
  message: string;
  ttlMs: number;
}

/**
 * How long a cleared key is remembered, so that a batch which read the data
 * before the change can't cache it afterwards. A batch that ran longer than this
 * is not cached.
 */
export const REMEMBER_CLEARED_MS = 60_000;

/** Stands in the cache for a cleared key. No encoded value has a colon. */
export const CLEARED = 'cleared:';

/** Keeps values for a limited time. */
export abstract class CacheStore {
  /** Returns the values that are cached, by key. Never fails. */
  abstract read<T>(namespace: string, keys: string[], decode: (message: string) => T): Promise<Map<string, T>>;

  /**
   * Leaves out the keys that were cleared after `startedAt`, the time of
   * `performance.now()` before the data was read: it could be old. Never fails:
   * without the cache, the clients still get their answers.
   */
  abstract write(namespace: string, entries: CacheEntry[], startedAt: number): Promise<void>;

  /** Throws when it fails, because old data would stay in the cache. */
  abstract delete(namespaces: string[], keys: string[]): Promise<void>;
}

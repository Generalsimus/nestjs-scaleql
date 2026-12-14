export interface CacheEntry {
  key: string;
  /** The encoded value. */
  message: string;
  ttlMs: number;
}

/** Keeps values for a limited time. */
export abstract class CacheStore {
  /** Returns the values that are cached, by key. Never fails. */
  abstract read<T>(namespace: string, keys: string[], decode: (message: string) => T): Promise<Map<string, T>>;

  /** Never fails: without the cache, the clients still get their answers. */
  abstract write(namespace: string, entries: CacheEntry[]): Promise<void>;

  /** Throws when it fails, because old data would stay in the cache. */
  abstract delete(namespaces: string[], keys: string[]): Promise<void>;
}

import { type CacheEntry, CacheStore } from '../storage/cache-store.js';

interface StoredValue {
  message: string;
  expiresAt: number;
  size: number;
}

/** 50 MB. The values are plain ASCII text, so a character is one byte. */
const MAX_SIZE = 50 * 2 ** 20;

/** About what Node.js needs to store an entry, besides its texts. */
const ENTRY_SIZE = 200;

/**
 * Keeps values in the memory of this server, for an app without Redis. When it is
 * full, the values that were not used for the longest time go first.
 */
export class MemoryCache extends CacheStore {
  /** In the order in which they were used, the oldest first. */
  private readonly values = new Map<string, StoredValue>();
  private size = 0;

  constructor(private readonly maxSize = MAX_SIZE) {
    super();
  }

  async read<T>(namespace: string, keys: string[], decode: (message: string) => T): Promise<Map<string, T>> {
    const found = new Map<string, T>();
    const now = performance.now();
    for (const key of keys) {
      const name = toName(namespace, key);
      const value = this.values.get(name);
      if (!value) continue;
      if (value.expiresAt <= now) {
        this.remove(name);
        continue;
      }
      // Moves it to the end.
      this.values.delete(name);
      this.values.set(name, value);
      found.set(key, decode(value.message));
    }
    return found;
  }

  async write(namespace: string, entries: CacheEntry[]): Promise<void> {
    const now = performance.now();
    for (const { key, message, ttlMs } of entries) {
      const name = toName(namespace, key);
      this.remove(name);
      const size = name.length + message.length + ENTRY_SIZE;
      // It would push out everything else.
      if (size > this.maxSize) continue;
      this.values.set(name, { message, expiresAt: now + ttlMs, size });
      this.size += size;
    }
    this.makeRoom();
  }

  async delete(namespaces: string[], keys: string[]): Promise<void> {
    for (const namespace of namespaces) {
      for (const key of keys) this.remove(toName(namespace, key));
    }
  }

  /**
   * Frees 10% at once. Removing one old value per write would be slow, as a Map
   * steps over its removed entries each time.
   */
  private makeRoom(): void {
    if (this.size <= this.maxSize) return;
    for (const name of this.values.keys()) {
      this.remove(name);
      if (this.size <= this.maxSize * 0.9) return;
    }
  }

  private remove(name: string): void {
    const value = this.values.get(name);
    if (!value) return;
    this.values.delete(name);
    this.size -= value.size;
  }
}

function toName(namespace: string, key: string): string {
  return `${namespace}:${key}`;
}

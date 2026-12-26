import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import type { RedisCache } from '../redis/redis-cache.js';
import type { RedisConnections } from '../redis/redis-connections.js';
import { type CacheEntry, CacheStore } from '../storage/cache-store.js';

const RETRY_MS = 1_000;
/** So that one step never gets too big. */
const KEYS_PER_STEP = 1_000;
/** About 10 MB. More would only fill the memory during a very long outage. */
const MAX_KEYS = 100_000;

interface CacheKey {
  namespace: string;
  key: string;
}

/**
 * The cache in Redis. What can't be cleared while Redis is away is remembered,
 * and cleared before this server reads the cache again.
 */
export class FallbackCache extends CacheStore {
  private readonly logger = new Logger(FallbackCache.name);
  private readonly toClear = new Map<string, CacheKey>();
  private isClearing = false;

  constructor(
    private readonly redis: RedisCache,
    private readonly connections: RedisConnections,
  ) {
    super();
  }

  async read<T>(namespace: string, keys: string[], decode: (message: string) => T): Promise<Map<string, T>> {
    if (this.toClear.size > 0) return new Map();
    return this.redis.read(namespace, keys, decode);
  }

  async write(namespace: string, entries: CacheEntry[], startedAt: number): Promise<void> {
    await this.redis.write(namespace, entries, startedAt);
  }

  async delete(namespaces: string[], keys: string[]): Promise<void> {
    if (this.connections.isReady) {
      try {
        await this.redis.delete(namespaces, keys);
        return;
      } catch (error) {
        // Redis answered, and would refuse it later too.
        if (error instanceof Error && error.cause instanceof ReplyError) throw error;
      }
    }
    this.remember(namespaces, keys);
  }

  private remember(namespaces: string[], keys: string[]): void {
    if (this.toClear.size + namespaces.length * keys.length > MAX_KEYS) {
      throw new Error(`Can't clear the cache: Redis is away, and ${MAX_KEYS} keys wait already`);
    }
    for (const namespace of namespaces) {
      for (const key of keys) this.toClear.set(`${namespace}:${key}`, { namespace, key });
    }
    void this.clearRemembered();
  }

  private async clearRemembered(): Promise<void> {
    if (this.isClearing) return;
    this.isClearing = true;
    while (this.toClear.size > 0) {
      await this.connections.whenReady();
      const step = [...this.toClear].slice(0, KEYS_PER_STEP);
      try {
        await Promise.all(step.map(([, { namespace, key }]) => this.redis.delete([namespace], [key])));
        // Not one that was cleared again meanwhile: it could be cached in between.
        for (const [name, entry] of step) {
          if (this.toClear.get(name) === entry) this.toClear.delete(name);
        }
      } catch (error) {
        this.logger.error(`${error}`);
        await sleep(RETRY_MS, undefined, { ref: false });
      }
    }
    this.isClearing = false;
  }
}

import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { type CacheEntry, CacheStore } from '../storage/cache-store.js';
import { RedisConnections } from './redis-connections.js';

/** A slower cache is no help: the request runs without it. */
const MAX_READ_MS = 1_000;

/**
 * Keeps values in Redis for a limited time, shared by all servers. A problem
 * while reading or writing is only logged: the request then runs as if nothing
 * was cached.
 *
 * Every command has one key. In a Redis cluster, the keys of one command would
 * have to be on the same node.
 */
export class RedisCache extends CacheStore {
  private readonly logger = new Logger(RedisCache.name);

  constructor(private readonly connections: RedisConnections) {
    super();
  }

  async read<T>(namespace: string, keys: string[], decode: (message: string) => T): Promise<Map<string, T>> {
    const values = new Map<string, T>();
    // Waiting for the connection would take longer than running the request.
    if (!this.connections.isReady) return values;
    const timer = new AbortController();
    try {
      const reads = Promise.all(keys.map(async (key) => {
        const message = await this.connections.commands.get(this.connections.key(namespace, key));
        if (message !== null) values.set(key, decode(message));
      }));
      await Promise.race([
        reads,
        sleep(MAX_READ_MS, undefined, { signal: timer.signal }),
      ]);
    } catch (error) {
      this.logger.error(`${namespace}: can't read the cache: ${error}`);
    } finally {
      timer.abort();
    }
    // A copy, because late values could still be added.
    return new Map(values);
  }

  async write(namespace: string, entries: CacheEntry[]): Promise<void> {
    try {
      await Promise.all(
        entries.map(({ key, message, ttlMs }) => this.connections.commands.set(
          this.connections.key(namespace, key),
          message,
          'PX',
          ttlMs,
        )),
      );
    } catch (error) {
      this.logger.error(`${namespace}: can't write the cache: ${error}`);
    }
  }

  async delete(namespaces: string[], keys: string[]): Promise<void> {
    await Promise.all(namespaces.flatMap((namespace) => keys.map((key) => this.connections.commands.del(this.connections.key(namespace, key)))));
  }
}

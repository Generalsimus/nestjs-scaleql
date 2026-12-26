import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { ReplyError } from 'ioredis';
import { toError } from '../serialization/to-error.js';
import { type CacheEntry, CacheStore, CLEARED, REMEMBER_CLEARED_MS } from '../storage/cache-store.js';
import { REPLACE } from './cache-scripts.js';
import { RedisConnections } from './redis-connections.js';

/** A slower cache is no help: the clients get their answers without it. */
const MAX_WAIT_MS = 1_000;

/** Clearing waits longer, because old data would stay in the cache. */
const MAX_DELETE_MS = 5_000;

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
    try {
      const reads = Promise.all(keys.map(async (key) => {
        const message = await this.connections.commands.get(this.connections.key(namespace, key));
        if (message !== null && !message.startsWith(CLEARED)) values.set(key, decode(message));
      }));
      await endsWithin(MAX_WAIT_MS, reads);
    } catch (error) {
      this.logger.error(`${namespace}: can't read the cache: ${error}`);
    }
    // A copy, because late values could still be added.
    return new Map(values);
  }

  async write(namespace: string, entries: CacheEntry[], startedAt: number): Promise<void> {
    // The answers are ready, so their clients must not wait for the connection.
    if (!this.connections.isReady) return;
    if (performance.now() - startedAt >= REMEMBER_CLEARED_MS) return;
    try {
      const writes = Promise.all(entries.map((entry) => this.writeEntry(this.connections.key(namespace, entry.key), entry, startedAt)));
      await endsWithin(MAX_WAIT_MS, writes);
    } catch (error) {
      this.logger.error(`${namespace}: can't write the cache: ${error}`);
    }
  }

  async delete(namespaces: string[], keys: string[]): Promise<void> {
    // Each time is a different one, so a late write can't mistake it for an older.
    const cleared = CLEARED + randomUUID();
    const deletes = Promise.all(namespaces.flatMap((namespace) => keys.map((key) => this.clear(this.connections.key(namespace, key), cleared))));
    let isDone: boolean;
    try {
      isDone = await endsWithin(MAX_DELETE_MS, deletes);
    } catch (cause) {
      throw new Error(`Can't clear the cache: ${toError(cause).message}`, { cause });
    }
    if (!isDone) {
      throw new Error(`Can't clear the cache: no answer from Redis after ${MAX_DELETE_MS} ms`);
    }
  }

  private async clear(redisKey: string, cleared: string): Promise<void> {
    const { commands } = this.connections;
    try {
      await commands.set(redisKey, cleared, 'PX', REMEMBER_CLEARED_MS);
    } catch (error) {
      if (!(error instanceof ReplyError)) throw error;
      // A full Redis refuses every write, but it still deletes.
      await commands.del(redisKey);
    }
  }

  /** Most keys are free, and need no script: Redis gets those writes together. */
  private async writeEntry(redisKey: string, { message, ttlMs }: CacheEntry, startedAt: number): Promise<void> {
    const { commands } = this.connections;
    const isWritten = await commands.set(redisKey, message, 'PX', ttlMs, 'NX');
    if (isWritten) return;
    const current = await commands.get(redisKey);
    // What another batch wrote meanwhile is as new as this.
    if (!current?.startsWith(CLEARED)) return;
    if (await this.wasCleared(redisKey, startedAt)) return;
    await REPLACE.run(commands, redisKey, current, message, ttlMs);
  }

  /**
   * Compares durations, because the clocks of two servers are never the same. The
   * time that the answer needs counts too, so a close call is not cached.
   */
  private async wasCleared(redisKey: string, since: number): Promise<boolean> {
    const leftMs = await this.connections.commands.pttl(redisKey);
    const clearedMs = REMEMBER_CLEARED_MS - leftMs - 1;
    return clearedMs < performance.now() - since;
  }
}

/** False when it takes longer. It goes on then, but nobody waits for it. */
async function endsWithin(ms: number, work: Promise<unknown>): Promise<boolean> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      work.then(() => true),
      sleep(ms, false, { signal: timer.signal }),
    ]);
  } finally {
    timer.abort();
  }
}

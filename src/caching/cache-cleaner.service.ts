import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { RedisCache } from '../redis/redis-cache.js';

/** Knows where in the cache the entries of each key function are. */
@Injectable()
export class CacheCleaner implements OnModuleInit, OnApplicationShutdown {
  /** Those of the running apps, for functions that can't inject one. */
  static readonly running = new Set<CacheCleaner>();

  /** Several queries can use the same function. */
  private readonly namespaces = new Map<object, Set<string>>();

  constructor(@Inject(RedisCache) private readonly cache: RedisCache) {}

  onModuleInit(): void {
    CacheCleaner.running.add(this);
  }

  onApplicationShutdown(): void {
    CacheCleaner.running.delete(this);
  }

  add(keyFunction: object, namespace: string): void {
    const namespaces = this.namespaces.get(keyFunction) ?? new Set();
    this.namespaces.set(keyFunction, namespaces.add(namespace));
  }

  has(keyFunction: object): boolean {
    return this.namespaces.has(keyFunction);
  }

  async clear(keyFunction: object, keys: string[]): Promise<void> {
    await this.cache.delete(
      [...(this.namespaces.get(keyFunction) ?? [])],
      keys,
    );
  }
}

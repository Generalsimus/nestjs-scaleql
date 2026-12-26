import type { FactoryProvider } from '@nestjs/common';
import { BATCH_MODULE_OPTIONS, type BatchModuleOptions } from '../batch-module.options.js';
import { FallbackCache } from '../fallback/fallback-cache.js';
import { FallbackTransport } from '../fallback/fallback-transport.js';
import { Outage } from '../fallback/outage.js';
import { MemoryCache } from '../memory/memory-cache.js';
import { MemoryTransport } from '../memory/memory-transport.js';
import { RedisCache } from '../redis/redis-cache.js';
import { RedisConnections } from '../redis/redis-connections.js';
import { RedisTransport } from '../redis/redis-transport.js';
import { CacheStore } from './cache-store.js';
import { Transport } from './transport.js';

/** Chooses Redis or the memory of this server. Nothing else has to know which. */
export const storageProviders: FactoryProvider[] = [
  {
    provide: RedisConnections,
    inject: [BATCH_MODULE_OPTIONS],
    useFactory: ({ redis, prefix }: BatchModuleOptions) => (redis ? new RedisConnections(redis, prefix) : null),
  },
  {
    provide: Transport,
    inject: [RedisConnections, BATCH_MODULE_OPTIONS],
    useFactory: (connections: RedisConnections | null, { fallback }: BatchModuleOptions): Transport => {
      if (!connections) return new MemoryTransport();
      const redis = new RedisTransport(connections);
      return fallback ? new FallbackTransport(redis, new Outage(connections)) : redis;
    },
  },
  {
    provide: CacheStore,
    inject: [RedisConnections, BATCH_MODULE_OPTIONS],
    useFactory: (connections: RedisConnections | null, { fallback }: BatchModuleOptions): CacheStore => {
      if (!connections) return new MemoryCache();
      const redis = new RedisCache(connections);
      return fallback ? new FallbackCache(redis, connections) : redis;
    },
  },
];

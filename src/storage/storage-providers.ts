import type { FactoryProvider } from '@nestjs/common';
import { BATCH_MODULE_OPTIONS, type BatchModuleOptions } from '../batch-module.options.js';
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
    inject: [RedisConnections],
    useFactory: (redis: RedisConnections | null): Transport => (redis ? new RedisTransport(redis) : new MemoryTransport()),
  },
  {
    provide: CacheStore,
    inject: [RedisConnections],
    useFactory: (redis: RedisConnections | null): CacheStore => (redis ? new RedisCache(redis) : new MemoryCache()),
  },
];

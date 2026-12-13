import { type DynamicModule, type FactoryProvider, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { BATCH_MODULE_OPTIONS, type BatchModuleAsyncOptions, type BatchModuleOptions } from './batch-module.options.js';
import { BatchRegistry } from './batching/batch-registry.service.js';
import { BatchRunner } from './batching/batch-runner.service.js';
import { BatchService } from './batching/batch.service.js';
import { RequestService } from './batching/request.service.js';
import { CacheCleaner } from './caching/cache-cleaner.service.js';
import { ItemCacheService } from './caching/item-cache.service.js';
import { checkModuleOptions } from './check-module-options.js';
import { RedisCache } from './redis/redis-cache.js';
import { RedisConnections } from './redis/redis-connections.js';
import { RedisTransport } from './redis/redis-transport.js';
import { relationResolvers } from './relations/relation-resolver.js';
import { loadOpenTelemetry } from './tracing/load-open-telemetry.js';
import { readPackageVersion } from './tracing/package-version.js';
import { Tracing } from './tracing/tracing.service.js';
import { RequestUserService } from './users/request-user.service.js';

/**
 * Import it once, in the root module. The decorators then work everywhere.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/module
 */
@Module({})
export class BatchModule {
  /** `BatchModule.forRoot({ redis: { url: 'redis://localhost:6379' } })` */
  static forRoot(options: BatchModuleOptions): DynamicModule {
    return createModule({ useFactory: () => options });
  }

  /** For options that come from another provider, such as ConfigService. */
  static forRootAsync(options: BatchModuleAsyncOptions): DynamicModule {
    return createModule(options);
  }
}

function createModule({ imports = [], inject, useFactory }: BatchModuleAsyncOptions): DynamicModule {
  const optionsProvider: FactoryProvider<BatchModuleOptions> = {
    provide: BATCH_MODULE_OPTIONS,
    inject,
    useFactory: async (...dependencies: unknown[]) => checkModuleOptions(await useFactory(...dependencies)),
  };
  const tracingProvider: FactoryProvider<Tracing> = {
    provide: Tracing,
    useFactory: async () => new Tracing(await loadOpenTelemetry(), await readPackageVersion()),
  };
  const moduleImports: ModuleMetadata['imports'] = [
    DiscoveryModule,
    ...imports,
  ];
  return {
    module: BatchModule,
    // Global, so the decorators work in every module of the app.
    global: true,
    imports: moduleImports,
    // Read late: models with relations can be loaded after this module.
    get providers(): Provider[] {
      return [
        optionsProvider,
        tracingProvider,
        RedisConnections,
        RedisTransport,
        RedisCache,
        CacheCleaner,
        BatchRunner,
        BatchService,
        BatchRegistry,
        ItemCacheService,
        RequestUserService,
        RequestService,
        ...relationResolvers,
      ];
    },
    exports: [RequestService],
  };
}

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { assertWholeNumber, MAX_TIMER_MS } from '../assert-whole-number.js';
import {
  BATCH_MODULE_OPTIONS,
  type BatchModuleOptions,
} from '../batch-module.options.js';
import { CacheCleaner } from '../caching/cache-cleaner.service.js';
import { itemNamespace, responseNamespace } from '../caching/namespaces.js';
import {
  type BatchDefinition,
  getBatchDefinition,
  toBatchName,
} from './batch-definition.js';
import { DEFAULT_TIMEOUT_MS } from './batch.service.js';

/** Finds and checks all batch methods of the app when it starts. */
@Injectable()
export class BatchRegistry implements OnModuleInit {
  private readonly classes = new Map<string, unknown>();

  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
    @Inject(MetadataScanner) private readonly scanner: MetadataScanner,
    @Inject(CacheCleaner) private readonly cleaner: CacheCleaner,
    @Inject(BATCH_MODULE_OPTIONS) private readonly options: BatchModuleOptions,
  ) {}

  onModuleInit(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const { instance } = wrapper;
      if (typeof instance !== 'object' || instance === null) continue;
      const prototype: unknown = Object.getPrototypeOf(instance);
      if (typeof prototype !== 'object' || prototype === null) continue;

      for (const methodName of this.scanner.getAllMethodNames(prototype)) {
        const method: unknown = Reflect.get(prototype, methodName);
        if (typeof method !== 'function') continue;
        const definition = getBatchDefinition(method);
        if (!definition) continue;
        const name = toBatchName(prototype, methodName);
        if (!wrapper.isDependencyTreeStatic()) {
          throw new Error(
            `${name}: a class with batch methods can't be request-scoped, or use something that is. One call answers the requests of many clients. Take the user from the batch instead`,
          );
        }
        this.add(name, prototype.constructor, definition);
      }
    }
  }

  private add(name: string, type: unknown, definition: BatchDefinition): void {
    if ((this.classes.get(name) ?? type) !== type) {
      throw new Error(
        `${name} exists twice. Both would use the same queue in Redis, so give the two classes different names`,
      );
    }
    this.classes.set(name, type);

    const { timeoutMs = DEFAULT_TIMEOUT_MS } = this.options;
    assertWholeNumber(
      `${name}: maxWaitMs + timeoutMs`,
      definition.maxWaitMs + timeoutMs,
      1,
      MAX_TIMER_MS,
    );

    const { key, ttlMs, itemCache } = definition;
    if (itemCache?.key) this.cleaner.add(itemCache.key, itemNamespace(name));
    if (key && ttlMs) this.cleaner.add(key, responseNamespace(name));
  }
}

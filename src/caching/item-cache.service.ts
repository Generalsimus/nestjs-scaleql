import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BatchUser } from '../batch.types.js';
import type { BatchHook } from '../batching/batch-definition.js';
import { mergeByKey } from '../batching/execute-batch.js';
import { decode } from '../serialization/codec.js';
import { toError } from '../serialization/to-error.js';
import { type CacheEntry, CacheStore } from '../storage/cache-store.js';
import { type Args, type Element, groupItems, type ItemCacheDefinition, type Items, toArgs, toElements, toEntries } from './elements.js';
import { itemNamespace } from './namespaces.js';

/** Answers elements from the cache and asks only for the missing ones. */
@Injectable()
export class ItemCacheService {
  private readonly logger = new Logger(ItemCacheService.name);

  constructor(@Inject(CacheStore) private readonly cache: CacheStore) {}

  /** `ask` sends a request to the next batch, with the hook of `writeItems`. */
  async run(name: string, definition: ItemCacheDefinition, args: Args, user: BatchUser | null, ask: (args: Args) => Promise<unknown>): Promise<unknown> {
    const elements = toElements(name, definition, args, user);
    // Nothing to look up, but the method may still have an answer.
    if (elements.length === 0) return ask(args);

    const items = await this.read(name, elements);
    const missing = elements.filter(({ id }) => !items.has(id));
    if (missing.length > 0) {
      const list = missing.map(({ value }) => value);
      const data = await ask({ ...args, [definition.listArg]: list });
      for (const [id, found] of groupItems(definition, missing, data)) {
        items.set(id, found);
      }
    }
    return elements.flatMap(({ id }) => items.get(id) ?? []);
  }

  /**
   * Caches what the method returns. The keys are made before it runs, because it
   * could change its args. Elements without items are not cached, so a new item
   * shows up at once.
   */
  writeItems(name: string, definition: ItemCacheDefinition): BatchHook {
    return (requests) => {
      const startedAt = performance.now();
      const elementsByKey = new Map<string, Element[]>();
      for (const { key, args, user } of mergeByKey(requests).values()) {
        this.logFailure(
          name,
          () => elementsByKey.set(
            key,
            toElements(name, definition, toArgs(args), user),
          ),
        );
      }

      return async (results) => {
        const entries: CacheEntry[] = [];
        for (const [key, elements] of elementsByKey) {
          const { data, error } = results.get(key) ?? {};
          if (error) continue;
          this.logFailure(
            name,
            () => entries.push(...toEntries(definition, elements, data)),
          );
        }
        await this.cache.write(itemNamespace(name), entries, startedAt);
      };
    };
  }

  /** Without the cache, the clients still get their answers. */
  private logFailure(name: string, run: () => void): void {
    try {
      run();
    } catch (error) {
      this.logger.error(`${name}: can't cache the items: ${toError(error).message}`);
    }
  }

  /** Returns the cached items by the id of their element. */
  private async read(name: string, elements: Element[]): Promise<Items> {
    const cached = await this.cache.read(
      itemNamespace(name),
      elements.filter(({ ttlMs }) => ttlMs > 0).map(({ key }) => key),
      decode<unknown[]>,
    );
    const items: Items = new Map();
    for (const { id, key } of elements) {
      const found = cached.get(key);
      if (found) items.set(id, found);
    }
    return items;
  }
}

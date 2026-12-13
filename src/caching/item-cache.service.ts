import { Inject, Injectable, Logger } from '@nestjs/common';
import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchUser } from '../batch.types.js';
import type { Batch, BatchHook } from '../batching/batch-definition.js';
import { mergeByKey } from '../batching/execute-batch.js';
import { type CacheEntry, RedisCache } from '../redis/redis-cache.js';
import { decode, encode } from '../serialization/codec.js';
import { hash } from '../serialization/hash.js';
import { toError } from '../serialization/to-error.js';
import { scopeKey } from '../users/scope-key.js';
import { itemNamespace } from './namespaces.js';

export type Args = Record<string, unknown>;

/** How to split a request into elements that are cached separately. */
export interface ItemCacheDefinition {
  /** Name of the arg that holds the elements. */
  listArg: string;
  /** The element that a returned item belongs to. */
  matchBy: (item: unknown) => unknown;
  /** The developer's own. It and `ttlMs` get the args without the list. */
  key?: (element: unknown, otherArgs: Args, user: BatchUser | null) => string;
  ttlMs: (element: unknown, otherArgs: Args) => number;
}

/** An element of the list, and where its items are in the cache. */
interface Element {
  /** Equal for equal elements. */
  id: string;
  value: unknown;
  key: string;
  /** 0 when it is not cached. */
  ttlMs: number;
}

type Items = Map<string, unknown[]>;

/** Answers elements from Redis and asks only for the missing ones. */
@Injectable()
export class ItemCacheService {
  private readonly logger = new Logger(ItemCacheService.name);

  constructor(@Inject(RedisCache) private readonly cache: RedisCache) {}

  /** `ask` sends a request to the next batch, with the hook of `writeItems`. */
  async run(
    { name }: Batch,
    definition: ItemCacheDefinition,
    args: Args,
    user: BatchUser | null,
    ask: (args: Args) => Promise<unknown>,
  ): Promise<unknown> {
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
      const elementsByKey = new Map<string, Element[]>();
      for (const { key, args, user } of mergeByKey(requests).values()) {
        this.logFailure(name, () =>
          elementsByKey.set(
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
          this.logFailure(name, () =>
            entries.push(...toEntries(definition, elements, data)),
          );
        }
        await this.cache.write(itemNamespace(name), entries);
      };
    };
  }

  /** Without the cache, the clients still get their answers. */
  private logFailure(name: string, run: () => void): void {
    try {
      run();
    } catch (error) {
      this.logger.error(
        `${name}: can't cache the items: ${toError(error).message}`,
      );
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

export function splitArgs(
  { listArg }: ItemCacheDefinition,
  args: Args,
): { list: unknown[]; otherArgs: Args } {
  const { [listArg]: list, ...otherArgs } = args;
  return { list: Array.isArray(list) ? list : [], otherArgs };
}

/** GraphQL args are always an object with names. */
export function toArgs(args: unknown): Args {
  return { ...(args as Args) };
}

function toElements(
  name: string,
  definition: ItemCacheDefinition,
  args: Args,
  user: BatchUser | null,
): Element[] {
  const { list, otherArgs } = splitArgs(definition, args);
  const elements = new Map<string, Element>();
  for (const value of list) {
    const id = toId(value);
    if (elements.has(id)) continue;
    const ttlMs = definition.ttlMs(value, otherArgs);
    assertWholeNumber(`${name}: itemCache.ttlMs`, ttlMs, 0);
    const key = definition.key
      ? definition.key(value, otherArgs, user)
      : scopeKey(user, hash([value, otherArgs]));
    elements.set(id, { id, value, key, ttlMs });
  }
  return [...elements.values()];
}

/**
 * Elements are compared as text, so an id that a database returns as "1" still
 * belongs to the element 1. Objects are equal when all their fields are.
 */
function toId(element: unknown): string {
  return typeof element === 'object' && element !== null
    ? hash(element)
    : String(element);
}

function toEntries(
  definition: ItemCacheDefinition,
  elements: Element[],
  data: unknown,
): CacheEntry[] {
  const items = groupItems(definition, elements, data);
  return elements.flatMap(({ id, key, ttlMs }) => {
    const found = items.get(id);
    return found && ttlMs > 0 ? [{ key, message: encode(found), ttlMs }] : [];
  });
}

/** Gives every item to its element. */
function groupItems(
  { listArg, matchBy }: ItemCacheDefinition,
  elements: Element[],
  data: unknown,
): Items {
  const requested = new Set(elements.map(({ id }) => id));
  const groups: Items = new Map();
  for (const item of Array.isArray(data) ? data : []) {
    if (item == null) continue;
    const element = matchBy(item);
    const id = toId(element);
    if (!requested.has(id)) {
      throw new Error(
        `itemCache.matchBy returned ${JSON.stringify(element)}, which is not in the requested ${listArg}`,
      );
    }
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

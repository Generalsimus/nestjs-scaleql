import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchUser } from '../batch.types.js';
import { encode } from '../serialization/codec.js';
import { hash } from '../serialization/hash.js';
import type { CacheEntry } from '../storage/cache-store.js';
import { scopeKey } from '../users/scope-key.js';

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
export interface Element {
  /** Equal for equal elements. */
  id: string;
  value: unknown;
  key: string;
  /** 0 when it is not cached. */
  ttlMs: number;
}

/** Items by the id of their element. */
export type Items = Map<string, unknown[]>;

export function splitArgs({ listArg }: ItemCacheDefinition, args: Args): { list: unknown[]; otherArgs: Args } {
  const { [listArg]: list, ...otherArgs } = args;
  return { list: Array.isArray(list) ? list : [], otherArgs };
}

/** GraphQL args are always an object with names. */
export function toArgs(args: unknown): Args {
  return { ...(args as Args) };
}

/** Equal elements count once. */
export function toElements(name: string, definition: ItemCacheDefinition, args: Args, user: BatchUser | null): Element[] {
  const { list, otherArgs } = splitArgs(definition, args);
  const elements = new Map<string, Element>();
  for (const value of list) {
    const id = toId(value);
    if (elements.has(id)) continue;
    const ttlMs = definition.ttlMs(value, otherArgs);
    assertWholeNumber(`${name}: itemCache.ttlMs`, ttlMs, 0);
    const key = definition.key ? definition.key(value, otherArgs, user) : scopeKey(user, hash([value, otherArgs]));
    elements.set(id, { id, value, key, ttlMs });
  }
  return [...elements.values()];
}

/**
 * Elements are compared as text, so an id that a database returns as "1" still
 * belongs to the element 1. Objects are equal when all their fields are.
 */
function toId(element: unknown): string {
  return typeof element === 'object' && element !== null ? hash(element) : String(element);
}

/** The found items, ready to cache. */
export function toEntries(definition: ItemCacheDefinition, elements: Element[], data: unknown): CacheEntry[] {
  const items = groupItems(definition, elements, data);
  return elements.flatMap(({ id, key, ttlMs }) => {
    const found = items.get(id);
    return found && ttlMs > 0 ? [{ key, message: encode(found), ttlMs }] : [];
  });
}

/** Gives every item to its element. */
export function groupItems({ listArg, matchBy }: ItemCacheDefinition, elements: Element[], data: unknown): Items {
  const requested = new Set(elements.map(({ id }) => id));
  const groups: Items = new Map();
  for (const item of Array.isArray(data) ? data : []) {
    if (item == null) continue;
    const element = matchBy(item);
    const id = toId(element);
    if (!requested.has(id)) {
      throw new Error(`itemCache.matchBy returned ${JSON.stringify(element)}, which is not in the requested ${listArg}`);
    }
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

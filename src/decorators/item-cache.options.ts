import type { KeyFunction } from '../batch.types.js';
import type { ItemCacheDefinition } from '../caching/item-cache.service.js';
import type { ListArg } from './list-arg.js';

type ElementOf<TList> =
  NonNullable<TList> extends readonly (infer TElement)[] ? TElement : never;

interface ItemCacheOptions<TArgs, TItem, TList extends keyof TArgs> {
  /** Name of the arg to split. Each of its elements is cached separately. */
  listArg: TList;

  /** The element a returned item belongs to, e.g. `(book) => book.id`. */
  matchBy: (item: TItem) => ElementOf<TArgs[TList]>;

  /**
   * The cache key of one element, and the only thing that decides who gets the
   * item. `otherArgs` are the args without the list; the key must include those
   * that change the item, and the user if the item is private. Default: a hash of
   * the element, all other args and the user.
   */
  key?: KeyFunction<
    [element: ElementOf<TArgs[TList]>, otherArgs: Omit<TArgs, TList>]
  >;

  /** Milliseconds to cache an element. 0 means not at all. */
  ttlMs:
    | number
    | ((
        element: ElementOf<TArgs[TList]>,
        otherArgs: Omit<TArgs, TList>,
      ) => number);
}

/** Caches the items of a query one by one. `listArg` can be any arg that is a list. */
export type BatchItemCacheOptions<TArgs, TItem> = {
  [K in ListArg<TArgs>]: ItemCacheOptions<TArgs, TItem, K>;
}[ListArg<TArgs>];

/** Drops the types, which only help developers. */
export function toItemCacheDefinition<TArgs, TItem>(
  options: BatchItemCacheOptions<TArgs, TItem>,
): ItemCacheDefinition {
  const { listArg, matchBy, key, ttlMs } = options as unknown as Omit<
    ItemCacheDefinition,
    'key' | 'ttlMs'
  > & {
    key?: ItemCacheDefinition['key'];
    ttlMs: number | ItemCacheDefinition['ttlMs'];
  };
  return {
    listArg,
    matchBy,
    key,
    ttlMs: typeof ttlMs === 'function' ? ttlMs : () => ttlMs,
  };
}

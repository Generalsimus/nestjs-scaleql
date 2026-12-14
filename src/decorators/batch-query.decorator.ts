import type { Type } from '@nestjs/common';
import { type GqlTypeReference, Query, type QueryOptions } from '@nestjs/graphql';
import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchErrorTtlFunction, BatchOptions, BatchTtlFunction } from '../batch.types.js';
import { type BatchDefinition, toBatchName } from '../batching/batch-definition.js';
import { batchMethod, type BatchMethodDecorator, type RequestHandler } from './batch-method.js';
import { type BatchItemCacheOptions, toItemCacheDefinition } from './item-cache.options.js';
import { setItemType } from '../relations/item-type.js';
import { registerOperation } from './register-operation.js';

export type BatchQueryOptions<TArgs = unknown, TItem = unknown> = QueryOptions &
  BatchOptions<TArgs> & {
    /**
     * Adds a second GraphQL query with this name. It takes the same arguments
     * and returns the first item found, or null.
     */
    findOne?: string;

    /**
     * Keeps each response in Redis for this many milliseconds. Requests with the
     * same `key` get it without running the method, so they can receive data that
     * is this old. A function can choose the time from the args or the key.
     * Default: 0, no cache.
     */
    cacheTtlMs?: number | BatchTtlFunction<TArgs>;

    /**
     * Also keeps errors that the method returns as `{ key, error }`, for this
     * many milliseconds. A function can choose the time from the error. Needs
     * `cacheTtlMs`. Errors that the method throws are never cached. Default: the
     * `errorTtlMs` of BatchModule.
     */
    errorTtlMs?: number | BatchErrorTtlFunction;

    /**
     * Caches the items one by one instead of the whole response. The method
     * only receives the elements of the list that are not in Redis yet.
     */
    itemCache?: BatchItemCacheOptions<TArgs, TItem>;
  };

/**
 * A GraphQL query that returns a list of `itemType`. Its requests are collected
 * in Redis and run as one batch. Replaces `@Query()` and `@Args()`. The query is
 * named after the method.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/batch-query
 */
export function BatchQuery<TArgs, TItem>(itemType: () => GqlTypeReference<TItem>, argsType: () => Type<TArgs>, options: BatchQueryOptions<TArgs, TItem> = {}): BatchMethodDecorator<TArgs, readonly unknown[] | null> {
  const { maxWaitMs, maxBatchWeight, weight, key, cacheTtlMs, errorTtlMs, itemCache, findOne, ...queryOptions } = options;

  return (target, propertyKey, descriptor) => {
    const name = toBatchName(target, String(propertyKey));
    // Without this, the cache would be off and nobody would notice.
    if ('ttlMs' in options) throw new Error(`${name}: ttlMs is now called cacheTtlMs`);
    const findMany = batchMethod(target, propertyKey, descriptor, {
      maxWaitMs,
      maxBatchWeight,
      weight,
      key,
      ...toCacheDefinition(name, { cacheTtlMs, errorTtlMs, itemCache }),
    });
    registerOperation(
      Query(() => [itemType()], queryOptions),
      argsType,
      target,
      propertyKey,
      descriptor,
    );

    setItemType(findMany, itemType);

    if (!findOne) return;
    if (findOne === (queryOptions.name ?? propertyKey)) {
      throw new Error(`${name}: findOne must differ from the query name`);
    }
    const findOneKey = `${String(propertyKey)}FindOne`;
    registerOperation(
      Query(itemType, { ...queryOptions, name: findOne, nullable: true }),
      argsType,
      target,
      findOneKey,
      defineFindOne(target, findOneKey, findMany),
    );
  };
}

/** Checks what can be checked at startup. */
function toCacheDefinition<TArgs, TItem>(name: string, { cacheTtlMs = 0, errorTtlMs, itemCache }: Pick<BatchQueryOptions<TArgs, TItem>, 'cacheTtlMs' | 'errorTtlMs' | 'itemCache'>): Pick<BatchDefinition, 'cacheTtlMs' | 'errorTtlMs' | 'itemCache'> {
  if (itemCache && cacheTtlMs !== 0) {
    throw new Error(`${name}: use either cacheTtlMs or itemCache, not both`);
  }
  if (errorTtlMs !== undefined && cacheTtlMs === 0) {
    throw new Error(`${name}: errorTtlMs needs cacheTtlMs`);
  }
  for (const [label, value] of Object.entries({
    cacheTtlMs,
    errorTtlMs,
    'itemCache.ttlMs': itemCache?.ttlMs,
  })) {
    if (typeof value === 'number') {
      assertWholeNumber(`${name}: ${label}`, value, 0);
    }
  }
  return {
    cacheTtlMs: toFunction(cacheTtlMs === 0 ? undefined : cacheTtlMs),
    errorTtlMs: toFunction(errorTtlMs),
    itemCache: itemCache && toItemCacheDefinition(itemCache),
  };
}

function toFunction<TInput extends unknown[]>(value: number | ((...input: TInput) => number) | undefined): ((...input: TInput) => number) | undefined {
  return typeof value === 'number' ? () => value : value;
}

/** Adds a method that returns the first item `findMany` finds. */
function defineFindOne(target: object, propertyKey: string, findMany: RequestHandler): PropertyDescriptor {
  const findOne: RequestHandler = async function (args, graphqlContext) {
    const items = (await findMany.call(this, args, graphqlContext)) as unknown[] | null;
    return items?.[0] ?? null;
  };
  // NestJS looks up guards, interceptors etc. on the function. Inheriting from
  // findMany applies all of them here too, also those added later by decorators
  // above @BatchQuery().
  Object.setPrototypeOf(findOne, findMany);

  const descriptor: PropertyDescriptor = {
    value: findOne,
    writable: true,
    configurable: true,
  };
  Object.defineProperty(target, propertyKey, descriptor);
  return descriptor;
}

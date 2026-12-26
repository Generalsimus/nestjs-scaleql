import type { Type } from '@nestjs/common';
import { type GqlTypeReference, Query, type QueryOptions, type ReturnTypeFunc, type ReturnTypeFuncValue } from '@nestjs/graphql';
import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchErrorTtlFunction, BatchOptions, BatchTtlFunction } from '../batch.types.js';
import { type BatchDefinition, toBatchName } from '../batching/batch-definition.js';
import { checkData, setQueryTypes, toItemType } from '../query-types.js';
import { batchMethod, type BatchMethodDecorator, type RequestHandler } from './batch-method.js';
import { type BatchItemCacheOptions, toItemCacheDefinition } from './item-cache.options.js';
import { registerOperation } from './register-operation.js';

/** The options of every batch query. */
export type BatchQueryOptions<TArgs = unknown> = QueryOptions &
  BatchOptions<TArgs> & {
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
  };

/** The options of a batch query that returns a list. */
export type BatchListQueryOptions<TArgs = unknown, TItem = unknown> = BatchQueryOptions<TArgs> & {
  /**
   * Adds a second GraphQL query with this name. It takes the same arguments
   * and returns the first item found, or null.
   */
  findOne?: string;

  /**
   * Caches the items one by one instead of the whole response. The method
   * only receives the elements of the list that are not in Redis yet.
   */
  itemCache?: BatchItemCacheOptions<TArgs, TItem>;
};

type OptionsFor<TArgs, TReturn> = TReturn extends readonly GqlTypeReference<infer TItem>[] ? BatchListQueryOptions<TArgs, TItem> : BatchQueryOptions<TArgs>;

/** Everything but a list. TypeScript shows this name in its errors. */
type NotAList = string | number | bigint | boolean | null | undefined | (object & { readonly [Symbol.iterator]?: never });

/** What the method returns for a request. A scalar can be anything, such as JSON. */
type DataFor<TReturn> = TReturn extends readonly unknown[] ? readonly unknown[] | null : TReturn extends Type ? NotAList : unknown;

/**
 * A GraphQL query whose requests are collected in Redis and run as one batch.
 * Replaces `@Query()` and `@Args()`. The query is named after the method.
 *
 * `returnType` and `argsType` describe a single request, as clients see it:
 * `() => [Book]` returns a list, and `() => Book` a single book.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/batch-query
 */
export function BatchQuery<TArgs, TReturn extends ReturnTypeFuncValue>(returnType: () => TReturn, argsType: () => Type<TArgs>, options?: OptionsFor<TArgs, TReturn>): BatchMethodDecorator<TArgs, DataFor<TReturn>>;
export function BatchQuery<TArgs>(returnType: ReturnTypeFunc, argsType: () => Type<TArgs>, options: BatchListQueryOptions<TArgs> = {}): BatchMethodDecorator<TArgs> {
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
      repeatable: true,
      checkData: (data) => checkData(name, returnType, data),
      ...toCacheDefinition(name, { cacheTtlMs, errorTtlMs, itemCache }),
    });
    const toListType = () => [toItemType(returnType, `${name}: itemCache`)];
    registerOperation(
      Query(itemCache ? toListType : returnType, queryOptions),
      argsType,
      target,
      propertyKey,
      descriptor,
    );

    setQueryTypes(findMany, { returnType, argsType });

    if (!findOne) return;
    if (findOne === (queryOptions.name ?? propertyKey)) {
      throw new Error(`${name}: findOne must differ from the query name`);
    }
    const findOneKey = `${String(propertyKey)}FindOne`;
    registerOperation(
      Query(() => toItemType(returnType, `${name}: findOne`), { ...queryOptions, name: findOne, nullable: true }),
      argsType,
      target,
      findOneKey,
      defineFindOne(target, findOneKey, findMany),
    );
  };
}

/** Checks what can be checked at startup. */
function toCacheDefinition<TArgs, TItem>(name: string, { cacheTtlMs = 0, errorTtlMs, itemCache }: Pick<BatchListQueryOptions<TArgs, TItem>, 'cacheTtlMs' | 'errorTtlMs' | 'itemCache'>): Pick<BatchDefinition, 'cacheTtlMs' | 'errorTtlMs' | 'itemCache'> {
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

export interface BatchOptions<TArgs = unknown> {
  /**
   * Most milliseconds a request waits in Redis for its batch to fill.
   * Default: 20.
   */
  maxWaitMs?: number;

  /**
   * Highest total `weight` of the requests in one batch. Without `weight`, every
   * request counts as 1, so this is the number of requests. A full batch runs
   * without waiting. Default: 100.
   */
  maxBatchWeight?: number;

  /**
   * How much a request counts towards `maxBatchWeight`, e.g.
   * `({ ids }) => ids.length`. With `itemCache`, the list only has the elements
   * that are not cached. A request that is heavier than `maxBatchWeight` runs in a
   * batch of its own; it is never split. Default: 1, which is also the least.
   */
  weight?: BatchWeightFunction<TArgs>;

  /**
   * Requests with the same key run once and share the response. It arrives as
   * `key` in the request. Default: a hash of all args and the user, so only
   * identical requests of one user are merged. Return a different key for each
   * request, e.g. `() => randomUUID()`, when every one of them has to run.
   */
  key?: BatchKeyFunction<TArgs>;
}

/**
 * Returns the key of a request. Requests with the same key run once, with the
 * args of the first, and share the response. So the key must include every arg
 * that changes the result.
 *
 * In a query it also decides which users share: with the user's id in the key,
 * everyone has their own answer. Without the user in it the answer is public, and
 * the method gets `user: null`. Include everything about the user that changes
 * the result. Mutations of two users are always kept apart.
 *
 * `user` is null for guests. Write its type to use more than the id, e.g.
 * `(args, user: User | null) => ...`.
 */
export type BatchKeyFunction<TArgs> = KeyFunction<[args: TArgs]>;

/** A function that also gets the user. Declared as a method, so developers can write their own user type. */
export type KeyFunction<TInput extends unknown[]> = {
  toKey(...input: [...TInput, user: BatchUser | null]): string;
}['toKey'];

/** Returns how much a request counts towards `maxBatchWeight`. */
export type BatchWeightFunction<TArgs> = (args: TArgs) => number;

/**
 * Returns how many milliseconds to cache the response of the request with this
 * `key`. 0 means it is not cached.
 */
export type BatchTtlFunction<TArgs> = (args: TArgs, key: string) => number;

/**
 * Returns how many milliseconds to cache an error, e.g.
 * `(error) => (error instanceof NotFoundException ? 5_000 : 0)`. 0 means it is
 * not cached.
 */
export type BatchErrorTtlFunction = (error: Error) => number;

/**
 * The user who sent a request. Keep it small, e.g. an id and a role: it is
 * stored in Redis with every request.
 */
export interface BatchUser {
  id: string | number;
}

/** One request inside a batch. */
export interface BatchRequest<TArgs, TUser extends BatchUser = BatchUser> {
  /**
   * Return it with the response. Unique within the batch: requests with the
   * same key arrive once and share the response.
   */
  key: string;
  /** The arguments of the GraphQL query or mutation. */
  args: TArgs;
  /**
   * What the `user` option of BatchModule returned. Null for guests, and when
   * the key doesn't use the user: then the answer is for everyone.
   */
  user: TUser | null;
}

/** The answer to the request with the same `key`. An error fails only that request. */
export type BatchResponse<TData> =
  | { key: string; data: TData; error?: undefined }
  | { key: string; error: Error; data?: undefined };

/** A resolver method that receives the whole batch. Responses can be in any order. */
export type BatchMethod<TArgs, TData = unknown> = (
  // `any` lets a method name its own user type.
  requests: BatchRequest<TArgs, any>[],
) => BatchResponse<TData>[] | Promise<BatchResponse<TData>[]>;

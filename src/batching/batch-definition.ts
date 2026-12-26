import type { BatchErrorTtlFunction, BatchMethod, BatchUser } from '../batch.types.js';
import type { ItemCacheDefinition } from '../caching/elements.js';
import type { Result } from '../serialization/result.js';
import type { QueuedRequest } from '../storage/transport.js';

/**
 * How to batch a resolver method, from the options of its decorator. Those know
 * the type of the args. Here it is dropped, which TypeScript only allows for
 * functions that are declared as methods.
 */
export interface BatchDefinition {
  maxWaitMs: number;
  maxBatchWeight: number;
  weight(args: unknown): number;
  /** A query only reads. It can run again when Redis lost its request or answer. */
  repeatable: boolean;
  /** The developer's own. Without it, requests are told apart by everything. */
  key?(args: unknown, user: BatchUser | null): string;
  /** Adds the user to the developer's key too. */
  alwaysPerUser: boolean;
  /** Not set when responses are not cached. */
  cacheTtlMs?(args: unknown, key: string): number;
  /** Not set when the default of the module counts. */
  errorTtlMs?: BatchErrorTtlFunction;
  itemCache?: ItemCacheDefinition;
  /** Throws when the method returned data that doesn't fit the GraphQL type. */
  checkData?(data: unknown): void;
}

export interface BatchResult extends Result {
  /** The error was not returned for this request: the method itself failed. */
  isFailure?: boolean;
}

/**
 * Runs before the method. What it returns runs after the method, and before the
 * clients get their answers.
 */
export type BatchHook = (requests: QueuedRequest[]) => (results: Map<string, BatchResult>) => Promise<void>;

/** A definition together with the resolver it runs on. */
export interface Batch extends BatchDefinition {
  /** Also the name of the queue, so it is the same on every server. */
  name: string;
  method: BatchMethod<unknown>;
  hook?: BatchHook;
}

const DEFINITION = 'nestjs-scaleql:batch';

/** Remembers the definition on the method, for the check at startup. */
export function setBatchDefinition(method: object, definition: BatchDefinition): void {
  Reflect.defineMetadata(DEFINITION, definition, method);
}

/** Returns undefined for every other method. */
export function getBatchDefinition(method: object): BatchDefinition | undefined {
  return Reflect.getOwnMetadata(DEFINITION, method);
}

/** `findBooks` of `BooksResolver` is `BooksResolver.findBooks`. */
export function toBatchName(resolver: object, methodName: string): string {
  return `${resolver.constructor.name}.${methodName}`;
}

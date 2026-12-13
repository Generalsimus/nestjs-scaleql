import { Inject } from '@nestjs/common';
import { assertWholeNumber, MAX_TIMER_MS } from '../assert-whole-number.js';
import type { BatchMethod } from '../batch.types.js';
import {
  type BatchDefinition,
  setBatchDefinition,
  toBatchName,
} from '../batching/batch-definition.js';
import { RequestService } from '../batching/request.service.js';

const REQUEST_SERVICE = Symbol('REQUEST_SERVICE');

/** A resolver instance, with the service NestJS puts on it. */
interface BatchResolver {
  [REQUEST_SERVICE]: RequestService;
}

export type BatchMethodDecorator<TArgs, TData = unknown> = <
  TMethod extends BatchMethod<TArgs, TData>,
>(
  target: object,
  propertyKey: string | symbol,
  descriptor: TypedPropertyDescriptor<TMethod>,
) => void;

/** Handles a single client's request. */
export type RequestHandler = (
  this: object,
  args: unknown,
  graphqlContext: unknown,
) => Promise<unknown>;

/**
 * Replaces the method in `descriptor` with a handler for single requests, which
 * adds each one to a batch. The original method runs once per batch.
 */
export function batchMethod(
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor,
  options: Partial<BatchDefinition>,
): RequestHandler {
  const methodName = String(propertyKey);
  const definition: BatchDefinition = {
    ...options,
    maxWaitMs: options.maxWaitMs ?? 20,
    maxBatchWeight: options.maxBatchWeight ?? 100,
    weight: options.weight ?? (() => 1),
    alwaysPerUser: options.alwaysPerUser ?? false,
  };
  const name = toBatchName(target, methodName);
  assertWholeNumber(
    `${name}: maxWaitMs`,
    definition.maxWaitMs,
    0,
    MAX_TIMER_MS,
  );
  assertWholeNumber(`${name}: maxBatchWeight`, definition.maxBatchWeight, 1);

  Inject(RequestService)(target, REQUEST_SERVICE);
  const original: BatchMethod<unknown> = descriptor.value;

  const handler: RequestHandler = function (args, graphqlContext) {
    // The class of the instance: several can inherit the same method.
    const batch = {
      ...definition,
      name: toBatchName(this, methodName),
      method: original.bind(this),
    };
    return (this as BatchResolver)[REQUEST_SERVICE].run(
      batch,
      args,
      graphqlContext,
    );
  };
  // Keeps @UseGuards() etc. working when they are applied first.
  for (const key of Reflect.getMetadataKeys(original)) {
    Reflect.defineMetadata(key, Reflect.getMetadata(key, original), handler);
  }
  setBatchDefinition(handler, definition);
  descriptor.value = handler;
  return handler;
}

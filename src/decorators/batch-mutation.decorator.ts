import type { Type } from '@nestjs/common';
import {
  Mutation,
  type MutationOptions,
  type ReturnTypeFunc,
} from '@nestjs/graphql';
import type { BatchOptions } from '../batch.types.js';
import { batchMethod, type BatchMethodDecorator } from './batch-method.js';
import { registerOperation } from './register-operation.js';

export type BatchMutationOptions<TArgs = unknown> = MutationOptions &
  BatchOptions<TArgs>;

/**
 * A GraphQL mutation whose requests are collected in Redis and run as one
 * batch. Replaces `@Mutation()` and `@Args()`. `returnType` and `argsType`
 * describe a single request, as clients see it.
 *
 * Identical mutations of one user in a batch run once, unless `key` tells them
 * apart. Mutations of two users are never merged, whatever the key is.
 */
export function BatchMutation<TArgs>(
  returnType: ReturnTypeFunc,
  argsType: () => Type<TArgs>,
  options: BatchMutationOptions<TArgs> = {},
): BatchMethodDecorator<TArgs> {
  const { maxWaitMs, maxBatchWeight, weight, key, ...mutationOptions } =
    options;

  return (target, propertyKey, descriptor) => {
    batchMethod(target, propertyKey, descriptor, {
      maxWaitMs,
      maxBatchWeight,
      weight,
      key,
      alwaysPerUser: true,
    });
    registerOperation(
      Mutation(returnType, mutationOptions),
      argsType,
      target,
      propertyKey,
      descriptor,
    );
  };
}

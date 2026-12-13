import type { Type } from '@nestjs/common';
import { Args, Context } from '@nestjs/graphql';

/**
 * Applies `operation`, a `@Query()` or `@Mutation()`, with `argsType` as its
 * arguments. NestJS calls the method with the args and the GraphQL context.
 */
export function registerOperation(
  operation: MethodDecorator,
  argsType: () => Type,
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor,
): void {
  // TypeScript records the parameter as an array. NestJS passes a single args
  // object, and ValidationPipe needs its real class. Read lazily, so classes
  // that import each other still work.
  Reflect.defineMetadata(
    'design:paramtypes',
    Object.defineProperty([undefined, Object], 0, {
      get: argsType,
      enumerable: true,
    }),
    target,
    propertyKey,
  );
  Args({ type: argsType })(target, propertyKey, 0);
  Context()(target, propertyKey, 1);
  operation(target, propertyKey, descriptor);
}

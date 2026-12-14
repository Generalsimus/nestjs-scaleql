import type { Type } from '@nestjs/common';
import { EXCEPTION_FILTERS_METADATA, GUARDS_METADATA, INTERCEPTORS_METADATA, PIPES_METADATA } from './nest-internals.js';

/** These run with the query itself, or not at all. */
const ENHANCERS = new Set<unknown>([EXCEPTION_FILTERS_METADATA, GUARDS_METADATA, INTERCEPTORS_METADATA, PIPES_METADATA]);

/** What NestJS and this package need to know about a class or method itself. */
const INTERNAL = /^(design|graphql|nestjs-scaleql|optional|scope|self):/;

/**
 * Gives a field what the developer's own decorators say about its query, such as
 * `@Roles('admin')` or `@Public()`. Global guards read it from the method and
 * from its class. What such a decorator is called, only the developer knows, so
 * everything is copied that doesn't belong to NestJS.
 */
export function copyAccessRules(query: { resolver: Type; method: object }, field: { resolver: Type; method: object }): void {
  copyMetadata(query.resolver, field.resolver);
  copyMetadata(query.method, field.method);
}

function copyMetadata(from: object, to: object): void {
  for (const key of Reflect.getMetadataKeys(from)) {
    if (ENHANCERS.has(key) || (typeof key === 'string' && INTERNAL.test(key))) continue;
    Reflect.defineMetadata(key, Reflect.getMetadata(key, from), to);
  }
}

/** Whether the query has guards of its own, with `@UseGuards()`. */
export function hasOwnGuards({ resolver, method }: { resolver: Type; method: object }): boolean {
  return Reflect.hasMetadata(GUARDS_METADATA, method) || Reflect.hasMetadata(GUARDS_METADATA, resolver);
}

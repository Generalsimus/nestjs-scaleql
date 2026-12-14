import type { Type } from '@nestjs/common';
import type { ResolveFieldOptions } from '@nestjs/graphql';

/** A field of a model that is filled by a batch query. */
export interface Relation {
  model: Type;
  field: string;
  /** Returns the resolver class. Called late, so files can import each other. */
  resolver: () => Type;
  /** Name of the method with `@BatchQuery()`. */
  query: string;
  /** The arg of the query that gets the value of `parentField`. */
  arg: string;
  parentField: string;
  /** The first item found instead of the whole list. */
  one: boolean;
  options: ResolveFieldOptions;
}

/** For errors. */
export function nameOf({ model, field }: Relation): string {
  return `@Relation() ${model.name}.${field}`;
}

import type { Type } from '@nestjs/common';
import type { ResolveFieldOptions } from '@nestjs/graphql';
import type { BatchRequest } from '../batch.types.js';
import { addRelation } from '../relations/relation-registry.js';

export type RelationOptions = ResolveFieldOptions & {
  /** The first item found instead of the whole list. Default: false. */
  one?: boolean;

  /**
   * Whether the field can be null. Default: true with `one`, because nothing may
   * be found, and false for a list, which is then empty.
   */
  nullable?: ResolveFieldOptions['nullable'];
};

/** Names of the methods that take a batch. */
type BatchMethodName<TResolver> = {
  [K in keyof TResolver]: TResolver[K] extends (requests: BatchRequest<any, any>[]) => unknown ? K : never;
}[keyof TResolver] &
  string;

type ArgsOf<TMethod> = TMethod extends (requests: BatchRequest<infer TArgs, any>[]) => unknown ? TArgs : never;

/**
 * Adds a field to a model and fills it with a batch query. Replaces `@Field()`:
 * the type of the field is what the query returns.
 *
 * `@Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks')` calls
 * `getAuthorBooks` with `authorIds` = [`id` of the model]. The calls for all
 * models in a response end up in the same batch.
 *
 * Clients can give the field all other arguments of the query. The field has the
 * access rules of the query: its `@UseGuards()` always run. Global guards run with
 * `fieldResolverEnhancers: ['guards']` in GraphQLModule, and see what your own
 * decorators say about the query, such as `@Roles()`.
 *
 * Models that extend this one have the field too.
 *
 * @param resolver The class that has the query.
 * @param arg The arg of the query that gets the value. If it is a list and the
 * value is not, it gets a list with the value.
 * @param parentField The field of this model that has the value, or a list.
 * @param query The name of the method with `@BatchQuery()`.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/relation
 */
export function Relation<TResolver extends object, TQuery extends BatchMethodName<TResolver>, TParentField extends string>(resolver: () => Type<TResolver>, arg: keyof ArgsOf<TResolver[TQuery]> & string, parentField: TParentField, query: TQuery, { one = false, nullable = one, ...options }: RelationOptions = {}): (model: { [K in TParentField]?: unknown }, propertyKey: string | symbol) => void {
  return (model, propertyKey) => addRelation({
    model: model.constructor as Type,
    field: String(propertyKey),
    resolver,
    query,
    arg,
    parentField,
    one,
    options: { ...options, nullable },
  });
}

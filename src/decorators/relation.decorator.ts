import type { Type } from '@nestjs/common';
import type { ResolveFieldOptions } from '@nestjs/graphql';
import type { BatchRequest } from '../batch.types.js';
import { addRelation } from '../relations/relation-resolver.js';
import type { ListArg } from './list-arg.js';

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
  [K in keyof TResolver]: TResolver[K] extends (
    requests: BatchRequest<any, any>[],
  ) => unknown
    ? K
    : never;
}[keyof TResolver] &
  string;

type ArgsOf<TMethod> = TMethod extends (
  requests: BatchRequest<infer TArgs, any>[],
) => unknown
  ? TArgs
  : never;

/**
 * Adds a field to a model and fills it with a batch query. Replaces `@Field()`:
 * the type of the field is what the query returns.
 *
 * `@Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks')` calls
 * `getAuthorBooks` with `authorIds` = [`id` of the model]. The calls for all
 * models in a response end up in the same batch.
 *
 * Guards of the query do not run for the field. Global guards run for it with
 * `fieldResolverEnhancers: ['guards']` in GraphQLModule.
 *
 * @param resolver The class that has the query.
 * @param listArg The arg of the query that gets the value.
 * @param parentField The field of this model that has the value, or a list.
 * @param query The name of the method with `@BatchQuery()`.
 *
 * @see https://generalsimus.github.io/nestjs-scaleql/reference/relation
 */
export function Relation<
  TResolver extends object,
  TQuery extends BatchMethodName<TResolver>,
  TParentField extends string,
>(
  resolver: () => Type<TResolver>,
  listArg: ListArg<ArgsOf<TResolver[TQuery]>> & string,
  parentField: TParentField,
  query: TQuery,
  { one = false, nullable = one, ...options }: RelationOptions = {},
): (
  model: { [K in TParentField]?: unknown },
  propertyKey: string | symbol,
) => void {
  return (model, propertyKey) =>
    addRelation({
      model: model.constructor as Type,
      field: String(propertyKey),
      resolver,
      query,
      listArg,
      parentField,
      one,
      options: { ...options, nullable },
    });
}

import { Inject, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Context, Parent, ResolveField, type ResolveFieldOptions, Resolver } from '@nestjs/graphql';
import { getReturnType, toItemType } from '../return-type.js';

/** A field of a model that is filled by a batch query. */
export interface RelationDefinition {
  model: Type;
  field: string;
  /** Returns the resolver class. Called late, so files can import each other. */
  resolver: () => Type;
  /** Name of the method with `@BatchQuery()`. */
  query: string;
  listArg: string;
  parentField: string;
  /** The first item found instead of the whole list. */
  one: boolean;
  options: ResolveFieldOptions;
}

type Queries = Record<string, (args: object, graphqlContext: unknown) => Promise<unknown[] | null>>;

/** The resolvers of all relations. BatchModule adds them to the app. */
export const relationResolvers: Type[] = [];

/**
 * Creates a resolver for the field. It calls the batch query like a client
 * would, so batching, caching and the separation of users work the same.
 */
export function addRelation(relation: RelationDefinition): void {
  const { model, field, listArg, parentField, query, one } = relation;

  class RelationResolver {
    constructor(private readonly moduleRef: ModuleRef) {}

    async resolve(parent: Record<string, unknown>, graphqlContext: unknown): Promise<unknown> {
      const value = parent[parentField];
      const elements = Array.isArray(value) ? value : [value];
      let items: unknown[] | null = [];
      if (value != null && elements.length > 0) {
        const resolver = this.moduleRef.get<Queries>(relation.resolver(), {
          strict: false,
        });
        items = await resolver[query]({ [listArg]: elements }, graphqlContext);
      }
      return one ? (items?.[0] ?? null) : items;
    }
  }

  const { prototype } = RelationResolver;
  Inject(ModuleRef)(RelationResolver, undefined, 0);
  Parent()(prototype, 'resolve', 0);
  Context()(prototype, 'resolve', 1);
  ResolveField(field, () => toFieldType(relation), relation.options)(prototype, 'resolve', Object.getOwnPropertyDescriptor(prototype, 'resolve')!);
  Resolver(() => model)(RelationResolver);
  relationResolvers.push(RelationResolver);
}

/** The field has the type that the query returns. */
function toFieldType({ model, field, resolver, query, one }: RelationDefinition) {
  const target = resolver();
  const name = `@Relation() ${model.name}.${field}`;
  const returnType = getReturnType(target?.prototype[query]);
  if (!returnType) {
    throw new Error(`${name}: ${target?.name} has no method ${query} with @BatchQuery()`);
  }
  const itemType = toItemType(returnType, name);
  return one ? itemType : [itemType];
}

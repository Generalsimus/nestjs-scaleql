import { Inject, type Type } from '@nestjs/common';
import { ExternalContextCreator, ModuleRef } from '@nestjs/core';
import { Args, Context, Info, PARAM_ARGS_METADATA, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { getQueryTypes, type QueryTypes, toItemType } from '../query-types.js';
import { copyAccessRules, hasOwnGuards } from './access-rules.js';
import { toFieldArgs } from './field-args.js';
import { GqlParamsFactory, PARAMTYPES_METADATA } from './nest-internals.js';
import { nameOf, type Relation } from './relation.js';

/** Calls the query, with what GraphQL gives every resolver. */
type CallQuery = (parent: unknown, args: object, graphqlContext: unknown, info: unknown) => Promise<unknown[] | null>;

/**
 * Creates a resolver for the field of a model. It calls the batch query like a
 * client would, so validation, batching, caching and the separation of users work
 * the same.
 */
export function createRelationResolver(relation: Relation, model: Type): Type {
  const { field, arg, parentField, one, options } = relation;
  const query = findQuery(relation);
  const fieldArgs = toFieldArgs(relation, query.types.argsType());

  class RelationResolver {
    private callQuery?: CallQuery;

    constructor(
      private readonly moduleRef: ModuleRef,
      private readonly contextCreator: ExternalContextCreator,
    ) {}

    async resolve(parent: Record<string, unknown>, args: object | undefined, graphqlContext: unknown, info: unknown): Promise<unknown> {
      const value = parent[parentField];
      // Nothing to look for.
      if (value == null || (Array.isArray(value) && value.length === 0)) return one ? null : [];

      this.callQuery ??= this.createCall();
      // The value comes last, so a client can never replace it.
      const queryArgs = { ...args, [arg]: fieldArgs.takesList && !Array.isArray(value) ? [value] : value };
      const items = await this.callQuery(parent, queryArgs, graphqlContext, info);
      return one ? (items?.[0] ?? null) : items;
    }

    /** With the pipes of the query and its own guards. Global guards run for the field. */
    private createCall(): CallQuery {
      const resolver = this.moduleRef.get<object>(query.resolver, { strict: false });
      return this.contextCreator.create(
        resolver,
        query.method,
        relation.query,
        PARAM_ARGS_METADATA,
        new GqlParamsFactory(),
        undefined,
        undefined,
        { guards: hasOwnGuards(query), interceptors: false, filters: false },
        'graphql',
      );
    }
  }

  const { prototype } = RelationResolver;
  Inject(ModuleRef)(RelationResolver, undefined, 0);
  Inject(ExternalContextCreator)(RelationResolver, undefined, 1);
  Parent()(prototype, 'resolve', 0);
  if (fieldArgs.type) Args({ type: () => fieldArgs.type! })(prototype, 'resolve', 1);
  Context()(prototype, 'resolve', 2);
  Info()(prototype, 'resolve', 3);
  // No classes: pipes check all args together when the query is called.
  Reflect.defineMetadata(PARAMTYPES_METADATA, [Object, Object, Object, Object], prototype, 'resolve');
  ResolveField(field, () => toFieldType(relation, query.types), options)(prototype, 'resolve', Object.getOwnPropertyDescriptor(prototype, 'resolve')!);
  Resolver(() => model)(RelationResolver);
  copyAccessRules(query, { resolver: RelationResolver, method: prototype.resolve });
  return RelationResolver;
}

function findQuery(relation: Relation): { resolver: Type; method: (...args: unknown[]) => unknown; types: QueryTypes } {
  const resolver = relation.resolver();
  const method = resolver?.prototype[relation.query];
  const types = getQueryTypes(method);
  if (!types) {
    throw new Error(`${nameOf(relation)}: ${resolver?.name} has no method ${relation.query} with @BatchQuery()`);
  }
  return { resolver, method, types };
}

/** The field has the type that the query returns. */
function toFieldType(relation: Relation, { returnType }: QueryTypes) {
  const itemType = toItemType(returnType, nameOf(relation));
  return relation.one ? itemType : [itemType];
}

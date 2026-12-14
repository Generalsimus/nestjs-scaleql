import type { Type } from '@nestjs/common';
import { TypeMetadataStorage } from '@nestjs/graphql';
import type { Relation } from './relation.js';
import { createRelationResolver } from './relation-resolver.js';

const relations: Relation[] = [];

/** By relation and model. Several apps in one process share them. */
const resolvers = new Map<Relation, Map<Type, Type>>();

export function addRelation(relation: Relation): void {
  relations.push(relation);
}

/**
 * The resolvers of all relations, which BatchModule adds to the app. Called when
 * NestJS reads the module: only then are all models and queries loaded.
 */
export function getRelationResolvers(): Type[] {
  return relations.flatMap((relation) => {
    const created = resolvers.get(relation) ?? new Map<Type, Type>();
    resolvers.set(relation, created);
    return findModels(relation).map((model) => {
      const resolver = created.get(model) ?? createRelationResolver(relation, model);
      created.set(model, resolver);
      return resolver;
    });
  });
}

/**
 * The model and those that extend it: NestJS gives a subclass the `@Field()`s of
 * its parent, but not the fields that have a resolver. An abstract type is never
 * in the schema, so it can't have a resolver itself.
 */
function findModels(relation: Relation): Type[] {
  return [...TypeMetadataStorage.getObjectTypesMetadata(), ...TypeMetadataStorage.getInterfacesMetadata()]
    .filter(({ isAbstract }) => !isAbstract)
    .map(({ target }) => target as Type)
    .filter((type) => isSameOrExtends(type, relation.model) && !isReplaced(relation, type));
}

/** Whether a nearer class has its own relation for the field. */
function isReplaced({ model, field }: Relation, type: Type): boolean {
  return relations.some((other) => other.field === field && other.model !== model && isSameOrExtends(other.model, model) && isSameOrExtends(type, other.model));
}

function isSameOrExtends(type: Type, parent: Type): boolean {
  return type === parent || type.prototype instanceof parent;
}

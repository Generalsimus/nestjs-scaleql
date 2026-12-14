import type { Type } from '@nestjs/common';
import { ArgsType, Field, Int, InterfaceType, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, Relation } from '../src/index.js';
import { startApp } from './support/start-app.js';

@ArgsType()
class BooksArgs {
  @Field(() => Int)
  authorId: number;
}

@Resolver()
class BooksResolver {
  @BatchQuery(() => [String], () => BooksArgs)
  books(requests: BatchRequest<BooksArgs>[]) {
    return requests.map(({ key, args }) => ({ key, data: [`book ${args.authorId}`] }));
  }

  @BatchQuery(() => [String], () => BooksArgs)
  poems(requests: BatchRequest<BooksArgs>[]) {
    return requests.map(({ key, args }) => ({ key, data: [`poem ${args.authorId}`] }));
  }
}

@ObjectType()
class Author {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: string[];
}

@ObjectType()
class Novelist extends Author {}

@ObjectType()
class Poet extends Novelist {
  @Relation(() => BooksResolver, 'authorId', 'id', 'poems')
  declare books: string[];
}

@ObjectType()
class YoungPoet extends Poet {}

@ObjectType({ isAbstract: true })
abstract class Person {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: string[];
}

@ObjectType()
class Editor extends Person {}

/** Without a decorator, GraphQL doesn't know the class itself. */
abstract class Worker {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: string[];
}

@ObjectType()
class Translator extends Worker {}

@InterfaceType({ resolveType: () => Publisher })
abstract class WithBooks {
  @Field(() => Int)
  id: number;

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: string[];
}

@ObjectType({ implements: () => [WithBooks] })
class Publisher extends WithBooks {}

/** Has a query for a model, named like the class. */
function createResolver(model: Type | typeof WithBooks): Type {
  @Resolver()
  class ModelResolver {
    @Query(() => model, { name: model.name })
    find() {
      return { id: 1 };
    }
  }
  return ModelResolver;
}

it.each([
  ['Author', 'book 1'],
  ['Novelist', 'book 1'],
  ['Poet', 'poem 1'],
  ['YoungPoet', 'poem 1'],
  ['Editor', 'book 1'],
  ['Translator', 'book 1'],
  ['Publisher', 'book 1'],
  ['WithBooks', 'book 1'],
])('%s has the nearest relation of the classes it extends', async (model, expected) => {
  const { ask } = await startApp([BooksResolver, ...[Author, Novelist, Poet, YoungPoet, Editor, Translator, Publisher, WithBooks].map(createResolver)]);
  expect(await ask(`{ ${model} { books } }`)).toEqual({ books: [expected] });
});

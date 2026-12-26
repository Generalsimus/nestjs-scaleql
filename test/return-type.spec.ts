import type { Type } from '@nestjs/common';
import { Field, GraphQLISODateTime, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, Relation } from '../src/index.js';
import { IdsArgs, ModeArgs, startApp } from './support/start-app.js';

@ObjectType()
class Book {
  @Field(() => Int)
  id: number;

  @Field()
  title: string;
}

const dune: Book = { id: 1, title: 'Dune' };

describe('a query for a single element', () => {
  let runs: string[][] = [];

  @Resolver(() => Book)
  class SingleResolver {
    @BatchQuery(() => Book, () => ModeArgs, {
      nullable: true,
      // Enough for all requests of a test to join one batch on a busy computer.
      maxWaitMs: 300,
      cacheTtlMs: ({ mode }) => (mode === 'cached' ? 5_000 : 0),
    })
    book(requests: BatchRequest<ModeArgs>[]) {
      runs.push(requests.map(({ args }) => args.mode));
      return requests.map(({ key, args: { mode } }) => {
        if (mode === 'error') return { key, error: new Error('no book') };
        return { key, data: mode === 'nothing' ? null : { ...dune, title: mode } };
      });
    }

    @BatchQuery(() => Int, () => IdsArgs)
    total(requests: BatchRequest<IdsArgs>[]) {
      return requests.map(({ key, args }) => ({ key, data: args.ids.length }));
    }

    @BatchQuery(() => GraphQLISODateTime, () => IdsArgs)
    day(requests: BatchRequest<IdsArgs>[]) {
      return requests.map(({ key }) => ({ key, data: new Date(0) }));
    }
  }

  it('answers every request of a batch with its own element', async () => {
    runs = [];
    const { ask } = await startApp([SingleResolver]);
    const modes = ['a', 'b', 'a', 'nothing', 'error'];
    const answers = await Promise.all(modes.map((mode) => ask(`{ book(mode: "${mode}") { title } }`)));
    expect(answers).toEqual([{ title: 'a' }, { title: 'b' }, { title: 'a' }, null, 'no book']);
    expect(runs).toHaveLength(1);
    expect(runs[0].toSorted()).toEqual(['a', 'b', 'error', 'nothing']);
  });

  it('caches the element', async () => {
    runs = [];
    const { ask } = await startApp([SingleResolver]);
    for (let round = 0; round < 2; round++) {
      expect(await ask('{ book(mode: "cached") { title } }')).toEqual({ title: 'cached' });
    }
    expect(runs).toEqual([['cached']]);
  });

  it('returns scalars, and shows the type in the schema', async () => {
    const { ask } = await startApp([SingleResolver]);
    expect(await ask('{ total(ids: [1, 2]) }')).toBe(2);
    expect(await ask('{ day(ids: []) }')).toBe('1970-01-01T00:00:00.000Z');
    expect(await ask('{ __type(name: "Query") { fields { name type { kind name ofType { name } } } } }')).toMatchObject({
      fields: expect.arrayContaining([
        { name: 'book', type: { kind: 'OBJECT', name: 'Book', ofType: null } },
        { name: 'total', type: { kind: 'NON_NULL', name: null, ofType: { name: 'Int' } } },
      ]),
    });
  });
});

describe('a return type that does not fit', () => {
  /** TypeScript refuses these too, so the tests hide the types from it. */
  const createResolver = (returnType: () => any, data: unknown, options: object = {}): Type => {
    @Resolver(() => Book)
    class WrongResolver {
      @BatchQuery(returnType, () => IdsArgs, options)
      find(requests: BatchRequest<IdsArgs>[]): any {
        return requests.map(({ key }) => ({ key, data }));
      }
    }
    return WrongResolver;
  };

  it.each([
    ['a list for () => Book', () => Book, [dune], 'returned a list. For a list, write () => [Book] instead of () => Book'],
    ['one book for () => [Book]', () => [Book], dune, 'returned data that is not a list. For a single element, write () => Book instead of () => [Book]'],
  ])('reports %s, and does not cache it', async (_name, returnType, data, message) => {
    const { ask } = await startApp([createResolver(returnType, data, { cacheTtlMs: 5_000 })]);
    for (let round = 0; round < 2; round++) {
      expect(await ask('{ find(ids: [1]) { id } }')).toBe(`WrongResolver.find ${message}`);
    }
  });

  it.each([
    ['findOne', { findOne: 'findFirst' }],
    ['itemCache', { itemCache: { listArg: 'ids', matchBy: ({ id }: Book) => id, ttlMs: 1 } }],
  ])('refuses %s for a single element at startup', async (option, options) => {
    await expect(startApp([createResolver(() => Book, dune, options)])).rejects.toThrow(`WrongResolver.find: ${option} needs a query that returns a list: write () => [Book] instead of () => Book`);
  });

  it('refuses a relation to a single element at startup', async () => {
    @Resolver()
    class OneResolver {
      @BatchQuery(() => Book, () => IdsArgs)
      one(requests: BatchRequest<IdsArgs>[]) {
        return requests.map(({ key }) => ({ key, data: dune }));
      }
    }
    @ObjectType()
    class Shelf {
      @Field(() => Int)
      id: number;

      @Relation(() => OneResolver, 'ids', 'id', 'one')
      books: Book[];
    }
    @Resolver()
    class ShelfResolver {
      @Query(() => Shelf)
      shelf() {
        return { id: 1 };
      }
    }
    await expect(startApp([OneResolver, ShelfResolver])).rejects.toThrow('@Relation() Shelf.books needs a query that returns a list');
  });

  // Only `npm run typecheck` looks at these.
  it('is refused by TypeScript', () => {
    const answer = <TData>(requests: BatchRequest<IdsArgs>[], data: TData) => requests.map(({ key }) => ({ key, data }));
    class Wrong {
      // @ts-expect-error A list for a single book.
      @BatchQuery(() => Book, () => IdsArgs)
      list(requests: BatchRequest<IdsArgs>[]) {
        return answer(requests, [dune]);
      }

      // @ts-expect-error A single book for a list.
      @BatchQuery(() => [Book], () => IdsArgs)
      single(requests: BatchRequest<IdsArgs>[]) {
        return answer(requests, dune);
      }

      // @ts-expect-error `findOne` is for lists.
      @BatchQuery(() => Book, () => IdsArgs, { findOne: 'first' })
      withFindOne(requests: BatchRequest<IdsArgs>[]) {
        return answer(requests, dune);
      }

      // @ts-expect-error `itemCache` is for lists.
      @BatchQuery(() => Book, () => IdsArgs, { itemCache: { listArg: 'ids', matchBy: () => 1, ttlMs: 1 } })
      withItemCache(requests: BatchRequest<IdsArgs>[]) {
        return answer(requests, dune);
      }
    }
    expect(Wrong).toBeDefined();
  });
});

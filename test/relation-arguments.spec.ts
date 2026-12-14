import { type ArgumentMetadata, type PipeTransform, ValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ArgsType, Field, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { Max, Min } from 'class-validator';
import { beforeEach, describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, Relation } from '../src/index.js';
import { startApp } from './support/start-app.js';

let batches: BatchRequest<any>[][] = [];
beforeEach(() => {
  batches = [];
});

/** The args that the method got, without the rest of the request. */
const receivedArgs = () => batches.map((batch) => batch.map(({ args }) => ({ ...args })));

@ArgsType()
class BooksArgs {
  @Field(() => Int)
  @Min(1)
  authorId: number;

  @Field(() => Int, { defaultValue: 2 })
  @Max(3)
  limit: number;

  @Field({ nullable: true })
  prefix?: string;
}

@ArgsType()
class BookCountsArgs {
  @Field(() => [Int])
  authorIds: number[];
}

@Resolver()
class BooksResolver {
  @BatchQuery(() => [String], () => BooksArgs)
  books(requests: BatchRequest<BooksArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args: { authorId, limit, prefix = '' } }) => ({
      key,
      data: ['a', 'b', 'c', 'd'].slice(0, limit).map((name) => `${prefix}${authorId}${name}`),
    }));
  }

  @BatchQuery(() => [Int], () => BookCountsArgs)
  bookCounts(requests: BatchRequest<BookCountsArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args }) => ({ key, data: args.authorIds.map((id) => id * 10) }));
  }
}

@ObjectType()
class Author {
  @Field(() => Int, { nullable: true })
  id: number | null;

  friendIds?: number[];

  @Relation(() => BooksResolver, 'authorId', 'id', 'books')
  books: string[];

  @Relation(() => BooksResolver, 'authorId', 'id', 'books', { one: true })
  firstBook: string | null;

  @Relation(() => BooksResolver, 'authorIds', 'id', 'bookCounts', { one: true })
  bookCount: number | null;

  @Relation(() => BooksResolver, 'authorIds', 'friendIds', 'bookCounts')
  friendBookCounts: number[];
}

@Resolver()
class AuthorsResolver {
  @Query(() => [Author])
  authors() {
    return [
      { id: 1, friendIds: [7, 8] },
      { id: 2, friendIds: [] },
    ];
  }

  @Query(() => Author)
  authorWithoutId() {
    return { id: null };
  }
}

const providers = [BooksResolver, AuthorsResolver];

describe('the arguments of a relation', () => {
  it('are those of the query, without the one that the model gives', async () => {
    const { ask } = await startApp(providers);
    const { fields } = (await ask('{ __type(name: "Author") { fields { name args { name defaultValue } } } }')) as { fields: { name: string; args: object[] }[] };
    const argsOf = (field: string) => fields.find(({ name }) => name === field)?.args;
    expect(argsOf('books')).toEqual([
      { name: 'limit', defaultValue: '2' },
      { name: 'prefix', defaultValue: null },
    ]);
    expect(argsOf('bookCount')).toEqual([]);
    expect(await ask('{ authors { books(authorId: 9) } }')).toContain('Unknown argument "authorId"');
  });

  it('go to the query with the value of the model, all in one batch', async () => {
    const { ask } = await startApp(providers);
    expect(await ask('{ authors { books(limit: 1) firstBook(prefix: "x") more: books(limit: 3) } }')).toEqual([
      { books: ['1a'], firstBook: 'x1a', more: ['1a', '1b', '1c'] },
      { books: ['2a'], firstBook: 'x2a', more: ['2a', '2b', '2c'] },
    ]);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(6);
  });

  it('get one value or a list, as the query takes it', async () => {
    const { ask } = await startApp(providers);
    expect(await ask('{ authors { books bookCount friendBookCounts } }')).toEqual([
      { books: ['1a', '1b'], bookCount: 10, friendBookCounts: [70, 80] },
      { books: ['2a', '2b'], bookCount: 20, friendBookCounts: [] },
    ]);
    const args = receivedArgs().flat();
    expect(args).toHaveLength(5);
    expect(args).toEqual(expect.arrayContaining([{ authorId: 1, limit: 2 }, { authorIds: [1] }, { authorIds: [7, 8] }]));
  });

  it('do not run the query when the model has no value', async () => {
    const { ask } = await startApp(providers);
    expect(await ask('{ authorWithoutId { books firstBook bookCount } }')).toEqual({ books: [], firstBook: null, bookCount: null });
    expect(batches).toEqual([]);
  });

  it('are validated like those of the query', async () => {
    const pipe = { provide: APP_PIPE, useValue: new ValidationPipe({ transform: true }) };
    const { ask } = await startApp([...providers, pipe]);
    expect(await ask('{ authors { books(limit: 4) } }')).toBe('Bad Request Exception');
    expect(await ask('{ books(authorId: 1, limit: 4) }')).toBe('Bad Request Exception');
    expect(batches).toEqual([]);
    expect(await ask('{ authors { books(limit: 3) } }')).toEqual([{ books: ['1a', '1b', '1c'] }, { books: ['2a', '2b', '2c'] }]);
  });

  it('reach a pipe together, with the class of the query', async () => {
    const seen: unknown[] = [];
    class RulesPipe implements PipeTransform {
      transform(value: object, { metatype }: ArgumentMetadata) {
        if (metatype !== BooksArgs) return value;
        seen.push({ ...value });
        return { ...value, prefix: 'piped ' };
      }
    }
    const { ask } = await startApp([...providers, { provide: APP_PIPE, useClass: RulesPipe }]);
    expect(await ask('{ authors { books(limit: 1) } }')).toEqual([{ books: ['piped 1a'] }, { books: ['piped 2a'] }]);
    expect(seen).toEqual([
      { authorId: 1, limit: 1 },
      { authorId: 2, limit: 1 },
    ]);
  });
});

describe('a wrong relation', () => {
  it('is refused by TypeScript', () => {
    class Wrong {
      id: number;

      // @ts-expect-error The query has no such argument.
      @Relation(() => BooksResolver, 'userId', 'id', 'books')
      arg: string[];

      // @ts-expect-error The model has no such field.
      @Relation(() => BooksResolver, 'authorId', 'authorId', 'books')
      parentField: string[];

      // @ts-expect-error The resolver has no such query.
      @Relation(() => BooksResolver, 'authorId', 'id', 'nothing')
      query: string[];
    }
    expect(Wrong).toBeDefined();
  });
});

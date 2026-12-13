import {
  ArgsType,
  Field,
  InputType,
  Int,
  ObjectType,
  Resolver,
} from '@nestjs/graphql';
import { describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest } from '../src/index.js';
import { IdsArgs, startApp } from './support/start-app.js';

@InputType()
class RefInput {
  @Field()
  type: string;

  @Field(() => Int)
  id: number;
}

@ArgsType()
class RefsArgs {
  @Field(() => [RefInput])
  refs: RefInput[];
}

@ArgsType()
class DaysArgs {
  @Field(() => [Date])
  days: Date[];
}

@ArgsType()
class PageArgs extends IdsArgs {
  @Field(() => Int)
  page: number;
}

@ObjectType()
class Labelled {
  @Field()
  label: string;

  type?: string;
  id?: number;
  at?: Date;
}

@Resolver()
class ElementsResolver {
  @BatchQuery(() => Labelled, () => RefsArgs, {
    itemCache: {
      listArg: 'refs',
      matchBy: ({ type = '', id = 0 }) => ({ id, type }),
      ttlMs: 5_000,
    },
  })
  byRef(requests: BatchRequest<RefsArgs>[]) {
    return requests.map(({ key, args }) => ({
      key,
      data: args.refs.map(({ type, id }) => ({
        type,
        id,
        label: `${type} ${id}`,
      })),
    }));
  }

  @BatchQuery(() => Labelled, () => DaysArgs, {
    itemCache: {
      listArg: 'days',
      matchBy: ({ at = new Date(0) }) => at,
      ttlMs: 5_000,
    },
  })
  byDay(requests: BatchRequest<DaysArgs>[]) {
    return requests.map(({ key, args }) => ({
      key,
      data: args.days.map((at) => ({ at, label: `${at.getMilliseconds()}` })),
    }));
  }

  // Changes its args, which must not change what is cached.
  @BatchQuery(() => Labelled, () => PageArgs, {
    itemCache: {
      listArg: 'ids',
      matchBy: ({ id = 0 }) => id,
      ttlMs: 5_000,
    },
  })
  byPage(requests: BatchRequest<PageArgs>[]) {
    return requests.map(({ key, args }) => {
      const label = `page ${args.page++}`;
      return { key, data: args.ids.map((id) => ({ id, label })) };
    });
  }

  @BatchQuery(() => Labelled, () => IdsArgs, {
    key: ({ ids }) => ids.join(),
    itemCache: {
      listArg: 'ids',
      matchBy: ({ id = 0 }) => id,
      key: (id, _otherArgs, user) => `${user!.id}:${id}`,
      ttlMs: 5_000,
    },
  })
  mixedKeys(requests: BatchRequest<IdsArgs>[]) {
    return requests.map(({ key }) => ({ key, data: [] }));
  }
}

describe('elements of the item cache', () => {
  const book = '{ type: "book", id: 1 }';
  const user = '{ type: "user", id: 2 }';

  it('tells objects apart by their fields', async () => {
    const { ask } = await startApp([ElementsResolver]);
    expect(
      await ask(`{ byRef(refs: [${book}, ${user}, ${book}]) { label } }`),
    ).toEqual([{ label: 'book 1' }, { label: 'user 2' }]);
    expect(await ask(`{ byRef(refs: [${user}]) { label } }`)).toEqual([
      { label: 'user 2' },
    ]);
  });

  it('tells dates apart by their milliseconds', async () => {
    const { ask } = await startApp([ElementsResolver]);
    const days = '"2026-01-01T00:00:00.100Z", "2026-01-01T00:00:00.900Z"';
    expect(await ask(`{ byDay(days: [${days}]) { label } }`)).toEqual([
      { label: '100' },
      { label: '900' },
    ]);
  });

  it('caches with the args the client sent', async () => {
    const { ask } = await startApp([ElementsResolver]);
    for (const page of [1, 2, 1]) {
      expect(
        await ask(`{ byPage(ids: [1], page: ${page}) { label } }`),
      ).toEqual([{ label: `page ${page}` }]);
    }
  });

  it('refuses private items in a public request', async () => {
    const { ask } = await startApp([ElementsResolver]);
    expect(await ask('{ mixedKeys(ids: [1]) { label } }', { id: 1 })).toContain(
      "itemCache.key uses the user, but key doesn't",
    );
  });
});

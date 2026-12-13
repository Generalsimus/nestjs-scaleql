import { randomUUID } from 'node:crypto';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Injectable,
  NotFoundException,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import {
  ArgsType,
  Field,
  GqlExecutionContext,
  GraphQLModule,
  InputType,
  Int,
  ObjectType,
  Resolver,
} from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { ArrayMaxSize } from 'class-validator';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BatchModule,
  BatchMutation,
  BatchQuery,
  type BatchRedisOptions,
  type BatchRequest,
  type BatchResponse,
  clearCache,
  clearCacheMany,
  Relation,
} from '../src/index.js';
import { redisOptions, redisUrl } from './support/start-app.js';

@ObjectType()
class Item {
  @Field(() => Int)
  id: number;

  @Field()
  label: string;

  @Field()
  createdAt: Date;
}

@InputType()
class CreateItemInput {
  @Field()
  label: string;
}

@ArgsType()
class ItemsArgs {
  @Field(() => [Int])
  @ArrayMaxSize(3)
  ids: number[];
}

@Injectable()
class NotForbiddenGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { ids } = GqlExecutionContext.create(context).getArgs<ItemsArgs>();
    return !ids.includes(403);
  }
}

@ArgsType()
class OwnedItemsArgs {
  @Field(() => [Int])
  ids: number[];

  @Field()
  owner: string;
}

@ArgsType()
class PairArgs {
  @Field()
  a: string;

  @Field()
  b: string;
}

@ArgsType()
class CreateItemArgs {
  @Field(() => CreateItemInput)
  input: CreateItemInput;
}

@ArgsType()
class BrokenArgs {
  @Field()
  mode: string;
}

interface TestUser {
  id: number;
  role?: string;
}

@ArgsType()
class ParentIdsArgs {
  @Field(() => [Int])
  parentIds: number[];
}

// `() => ChildrenResolver` is needed: that class is defined further down.
@ObjectType()
class ParentItem {
  @Field(() => Int, { nullable: true })
  id: number | null;

  itemIds: number[];

  @Relation(() => ChildrenResolver, 'parentIds', 'id', 'children')
  children: string[];

  @Relation(() => ChildrenResolver, 'parentIds', 'id', 'childCounts', {
    one: true,
    nullable: false,
  })
  childCount: number;

  @Relation(() => ChildrenResolver, 'parentIds', 'id', 'children', {
    one: true,
  })
  firstChild: string | null;

  // `itemIds` is a list itself.
  @Relation(() => ItemsResolver, 'ids', 'itemIds', 'items')
  items: Item[];
}

const modeKey = ({ mode }: BrokenArgs) => `mode:${mode}`;
const roleItemKey = (id: number, _otherArgs: object, user: TestUser | null) =>
  `${user?.role}:${id}`;
const ownModeKey = ({ mode }: BrokenArgs, user: TestUser | null) =>
  `${user?.id}:${mode}`;
const uncachedKey = ({ mode }: BrokenArgs) => mode.toLowerCase();

// Every batch the resolver methods received, from all apps in the test.
let batches: BatchRequest<object>[][] = [];
const createdAt = new Date('2026-01-01T00:00:00.000Z');

@Resolver(() => Item)
class ItemsResolver {
  // The guard is above on purpose: it must protect `item` as well as `items`.
  @UseGuards(NotForbiddenGuard)
  @BatchQuery(() => Item, () => ItemsArgs, {
    findOne: 'item',
    maxWaitMs: 400,
  })
  async items(requests: BatchRequest<ItemsArgs>[]) {
    batches.push(requests);
    // Reversed: responses are matched by key, not by position.
    return requests.toReversed().map(({ key, args: { ids } }) => ({
      key,
      data: ids
        .filter((id) => id !== 404)
        .map((id) => ({ id, label: `item ${id}`, createdAt })),
    }));
  }

  // Waits far longer than the test, so only a full batch can run it.
  @BatchQuery(() => String, () => PairArgs, {
    name: 'pair',
    maxWaitMs: 60_000,
    maxBatchWeight: 3,
  })
  getPair(requests: BatchRequest<PairArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args }) => ({
      key,
      data: [`${args.a}-${args.b}`],
    }));
  }

  // A request counts as many as it has ids. Owner "bad" gives a wrong weight.
  @BatchQuery(() => Int, () => OwnedItemsArgs, {
    maxWaitMs: 1_000,
    maxBatchWeight: 10,
    weight: ({ ids, owner }) => (owner === 'bad' ? -1 : ids.length),
  })
  weighted(requests: BatchRequest<OwnedItemsArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args }) => ({ key, data: args.ids }));
  }

  @BatchQuery(() => Item, () => OwnedItemsArgs, {
    maxWaitMs: 1_000,
    maxBatchWeight: 10,
    weight: ({ ids }) => ids.length,
    itemCache: { listArg: 'ids', matchBy: (item) => item.id, ttlMs: 5_000 },
  })
  weightedItems(requests: BatchRequest<OwnedItemsArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args: { ids, owner } }) => ({
      key,
      data: ids.map((id) => ({ id, label: owner, createdAt })),
    }));
  }

  // Upper and lower case count as the same request.
  @BatchQuery(() => String, () => BrokenArgs, {
    maxWaitMs: 50,
    key: uncachedKey,
  })
  byKey(requests: BatchRequest<BrokenArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args }) => ({ key, data: [args.mode] }));
  }

  // Cached only with mode "cache".
  @BatchQuery(() => String, () => BrokenArgs, {
    findOne: 'whoAmI',
    maxWaitMs: 50,
    ttlMs: ({ mode }) => (mode === 'cache' ? 5_000 : 0),
  })
  whoAreWe(requests: BatchRequest<BrokenArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, user }) => ({
      key,
      data: [user ? `${user.id} ${user.role}` : 'guest'],
    }));
  }

  @BatchQuery(() => Int, () => BrokenArgs, {
    key: modeKey,
    ttlMs: 5_000,
  })
  counter(requests: BatchRequest<BrokenArgs>[]) {
    batches.push(requests);
    return requests.map(({ key }) => ({ key, data: [batches.length] }));
  }

  @BatchQuery(() => String, () => BrokenArgs, {
    key: ({ mode }) => mode,
    maxWaitMs: 50,
  })
  forEveryone(requests: BatchRequest<BrokenArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, user }) => ({ key, data: [String(user)] }));
  }

  // Admins share one answer, everyone else has their own.
  @BatchQuery(() => String, () => BrokenArgs, {
    key: ({ mode }, user: TestUser | null) =>
      `${user?.role === 'admin' ? 'admins' : user?.id}:${mode}`,
    maxWaitMs: 50,
    ttlMs: 5_000,
  })
  perRole(requests: BatchRequest<BrokenArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, user }) => ({
      key,
      data: [user?.role === 'admin' ? 'all' : `of ${user?.id}`],
    }));
  }

  @BatchQuery(() => Item, () => ItemsArgs, {
    key: ({ ids }, user: TestUser | null) => `${user?.role}:${ids.join()}`,
    itemCache: {
      listArg: 'ids',
      matchBy: (item) => item.id,
      key: roleItemKey,
      ttlMs: 5_000,
    },
  })
  roleItems(requests: BatchRequest<ItemsArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, args: { ids }, user }) => ({
      key,
      data: ids.map((id) => ({ id, label: `${user?.role}`, createdAt })),
    }));
  }

  @BatchQuery(() => Int, () => BrokenArgs, {
    key: ownModeKey,
    ttlMs: 5_000,
  })
  ownCounter(requests: BatchRequest<BrokenArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, user }) => ({ key, data: [user?.id ?? 0] }));
  }

  // The item key forgets the user, the request key has it by default.
  @BatchQuery(() => Item, () => ItemsArgs, {
    itemCache: {
      listArg: 'ids',
      matchBy: (item) => item.id,
      key: (id) => `${id}`,
      ttlMs: 5_000,
    },
  })
  publicItems(requests: BatchRequest<ItemsArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, args: { ids }, user }) => ({
      key,
      data: ids.map((id) => ({ id, label: `for ${user?.id}`, createdAt })),
    }));
  }

  @BatchQuery(() => String, () => BrokenArgs, { ttlMs: () => NaN })
  badTtl(requests: BatchRequest<BrokenArgs>[]) {
    batches.push(requests);
    return requests.map(({ key }) => ({ key, data: [key] }));
  }

  @BatchQuery(() => Item, () => BrokenArgs, {
    findOne: 'cachedOne',
    maxWaitMs: 10,
    key: modeKey,
    ttlMs: (_args, key) =>
      key === 'mode:live' ? 0 : key.startsWith('mode:long') ? 5_000 : 500,
  })
  cached(requests: BatchRequest<BrokenArgs>[]): BatchResponse<Item[]>[] {
    batches.push(requests);
    return requests.map(({ key, args: { mode } }) =>
      mode === 'fail'
        ? { key, error: new Error('try again') }
        : { key, data: [{ id: batches.length, label: mode, createdAt }] },
    );
  }

  // Finds no item for 404, and an item nobody asked for with owner "wrong".
  @BatchQuery(() => Item, () => OwnedItemsArgs, {
    findOne: 'ownedItem',
    itemCache: {
      listArg: 'ids',
      matchBy: (item) => item.id,
      ttlMs: (id) => (id === 7 ? 0 : 500),
    },
  })
  ownedItems(requests: BatchRequest<OwnedItemsArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args: { ids, owner } }) => ({
      key,
      data: ids
        .filter((id) => id !== 404)
        .map((id) => ({
          id: owner === 'wrong' ? id + 1 : id,
          label: `${owner} ${id}`,
          createdAt,
        }))
        .toReversed(),
    }));
  }

  @BatchMutation(() => Item, () => CreateItemArgs, { maxWaitMs: 50 })
  createItem(requests: BatchRequest<CreateItemArgs>[]): BatchResponse<Item>[] {
    batches.push(requests);
    return requests.map(({ key, args: { input } }, index) =>
      input.label === 'bad'
        ? { key, error: new NotFoundException('No such thing') }
        : { key, data: { id: index + 1, label: input.label, createdAt } },
    );
  }

  @BatchMutation(() => Int, () => CreateItemArgs, {
    maxWaitMs: 50,
    key: () => randomUUID(),
  })
  createEach(requests: BatchRequest<CreateItemArgs>[]) {
    return requests.map(({ key }, index) => ({ key, data: index + 1 }));
  }

  @BatchMutation(() => Int, () => CreateItemArgs, {
    maxWaitMs: 50,
    key: ({ input }) => input.label,
  })
  createOnce(requests: BatchRequest<CreateItemArgs, TestUser>[]) {
    return requests.map(({ key, user }) => ({ key, data: user?.id ?? 0 }));
  }

  @BatchQuery(() => Int, () => BrokenArgs)
  broken([{ args }]: BatchRequest<BrokenArgs>[]):
    BatchResponse<number[]>[] | Promise<never> {
    if (args.mode === 'throw') throw new Error('database is down');
    if (args.mode === 'hang') return new Promise(() => {});
    return [{ key: 'not-a-request', data: [1] }];
  }
}

@Resolver(() => ParentItem)
class ChildrenResolver {
  // Id 0 becomes null: a parent without a value for its relations.
  @BatchQuery(() => ParentItem, () => ParentIdsArgs)
  parents(requests: BatchRequest<ParentIdsArgs>[]) {
    return requests.map(({ key, args }) => ({
      key,
      data: args.parentIds.map((id) => ({ id: id || null, itemIds: [id, 9] })),
    }));
  }

  // Parent 2 has no children.
  @BatchQuery(() => String, () => ParentIdsArgs, { maxWaitMs: 100 })
  children(requests: BatchRequest<ParentIdsArgs, TestUser>[]) {
    batches.push(requests);
    return requests.map(({ key, args, user }) => ({
      key,
      data: args.parentIds
        .filter((id) => id !== 2)
        .flatMap((id) => [`${id}a of ${user?.id}`, `${id}b of ${user?.id}`]),
    }));
  }

  @BatchQuery(() => Int, () => ParentIdsArgs, { maxWaitMs: 100 })
  childCounts(requests: BatchRequest<ParentIdsArgs>[]) {
    batches.push(requests);
    return requests.map(({ key, args }) => ({
      key,
      data: args.parentIds.map((id) => (id === 2 ? 0 : 2)),
    }));
  }
}

describe('batching through Redis', () => {
  let apps: INestApplication[];
  let prefix: string;

  const startApp = async (redis: BatchRedisOptions = redisOptions) => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphQLModule.forRoot<ApolloDriverConfig>({
          driver: ApolloDriver,
          autoSchemaFile: true,
        }),
        BatchModule.forRoot({
          redis,
          prefix,
          timeoutMs: 500,
          user: ({ req }) => JSON.parse(req.headers['x-user'] ?? 'null'),
        }),
      ],
      providers: [ItemsResolver, ChildrenResolver],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.listen(0);
    apps.push(app);
    return app;
  };

  const send = async (app: INestApplication, query: string, user?: object) => {
    const post = request(app.getHttpServer()).post('/graphql');
    if (user) post.set('x-user', JSON.stringify(user));
    return (await post.send({ query })).body;
  };

  beforeEach(() => {
    batches = [];
    apps = [];
    prefix = `test-${randomUUID()}`;
  });

  afterEach(async () => {
    await Promise.all(apps.map((app) => app.close()));
  });

  it('runs requests from two servers as one batch', async () => {
    const [first, second] = [await startApp(), await startApp()];
    const ids = Array.from({ length: 20 }, (_, index) => index + 1);

    const bodies = await Promise.all(
      ids.map((id) =>
        send(id % 2 ? first : second, `{ item(ids: [${id}]) { id label } }`),
      ),
    );

    expect(bodies).toEqual(
      ids.map((id) => ({ data: { item: { id, label: `item ${id}` } } })),
    );
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(ids.length);
    expect(new Set(batches[0].map(({ key }) => key)).size).toBe(ids.length);
  });

  describe('weight', () => {
    const idList = (count: number) =>
      Array.from({ length: count }, (_, index) => index + 1);
    const ask = async (
      app: INestApplication,
      count: number,
      owner: string,
      query = 'weighted',
    ) => {
      const fields = query === 'weighted' ? '' : '{ id }';
      const body = await send(
        app,
        `{ ${query}(ids: [${idList(count)}], owner: "${owner}") ${fields} }`,
      );
      return body.data[query].length;
    };
    const batchLengths = () =>
      batches.map((requests) => requests.length).toSorted((a, b) => a - b);

    it('runs a batch at once when the total weight is reached', async () => {
      const [first, second] = [await startApp(), await startApp()];
      const start = Date.now();

      const counts = await Promise.all([
        ask(first, 4, 'a'),
        ask(second, 3, 'b'),
        ask(first, 3, 'c'),
      ]);

      expect(Date.now() - start).toBeLessThan(800);
      expect(counts).toEqual([4, 3, 3]);
      expect(batchLengths()).toEqual([3]);
    });

    it('starts the next batch when a request does not fit', async () => {
      const app = await startApp();
      const counts = await Promise.all([ask(app, 6, 'a'), ask(app, 6, 'b')]);
      expect(counts).toEqual([6, 6]);
      expect(batchLengths()).toEqual([1, 1]);
    });

    it('runs a request over the limit alone', async () => {
      const app = await startApp();
      const counts = await Promise.all([ask(app, 4, 'a'), ask(app, 25, 'b')]);
      expect(counts).toEqual([4, 25]);
      expect(batchLengths()).toEqual([1, 1]);
    });

    it('counts a request of weight 0 as 1', async () => {
      const app = await startApp();
      const start = Date.now();
      await Promise.all(idList(10).map((id) => ask(app, 0, `owner ${id}`)));
      expect(Date.now() - start).toBeLessThan(800);
      expect(batchLengths()).toEqual([10]);
    });

    it('counts only the elements that are not cached', async () => {
      const app = await startApp();
      await ask(app, 10, 'a', 'weightedItems');
      batches = [];

      // 2 + 2 missing ids. With the cached ones it would be 24.
      const counts = await Promise.all([
        ask(app, 12, 'a', 'weightedItems'),
        ask(app, 2, 'b', 'weightedItems'),
      ]);

      expect(counts).toEqual([12, 2]);
      expect(batchLengths()).toEqual([2]);
    });

    it('reports a wrong weight', async () => {
      const app = await startApp();
      const body = await send(app, '{ weighted(ids: [1], owner: "bad") }');
      expect(body.errors[0].message).toContain(
        'ItemsResolver.weighted: weight',
      );
      expect(batches).toHaveLength(0);
    });
  });

  // In a cluster, the connections are spread over the nodes.
  it
    .skipIf(redisOptions.cluster)
    .each<[string, (url: URL) => BatchRedisOptions]>([
      ['a url with settings', (url) => ({ url: url.href })],
      [
        'host and port',
        (url) => ({ host: url.hostname, port: Number(url.port) }),
      ],
    ])('connects with %s', async (_, toOptions) => {
    const connectionName = `test-${randomUUID()}`;
    const app = await startApp({
      ...toOptions(new URL(redisUrl)),
      connectionName,
    });

    const body = await send(app, '{ items(ids: [1]) { id } }');
    expect(body.data).toEqual({ items: [{ id: 1 }] });

    const redis = new Redis(redisUrl);
    const clients = await redis.client('LIST');
    redis.disconnect();
    // One connection for commands and one that listens for replies.
    expect(String(clients).split(`name=${connectionName}`)).toHaveLength(3);
  });

  it('runs a full batch without waiting', async () => {
    const app = await startApp();

    const bodies = await Promise.all(
      [1, 2, 3].map((n) => send(app, `{ pair(a: "a${n}", b: "b${n}") }`)),
    );

    expect(bodies.map((body) => body.data.pair)).toEqual([
      ['a1-b1'],
      ['a2-b2'],
      ['a3-b3'],
    ]);
    expect(batches).toHaveLength(1);
  });

  it('keeps null results and dates intact', async () => {
    const app = await startApp();

    const [missing, found] = await Promise.all([
      send(app, '{ item(ids: [404]) { id } }'),
      send(app, '{ item(ids: [1]) { createdAt } }'),
    ]);

    expect(missing).toEqual({ data: { item: null } });
    expect(found.data.item.createdAt).toBe(createdAt.toISOString());
  });

  it('fails only the mutation whose result is an error', async () => {
    const app = await startApp();
    const create = (label: string) =>
      send(
        app,
        `mutation { createItem(input: { label: "${label}" }) { label } }`,
      );

    const [good, bad] = await Promise.all([create('good'), create('bad')]);

    expect(batches).toHaveLength(1);
    expect(good).toEqual({ data: { createItem: { label: 'good' } } });
    expect(bad.errors[0].message).toBe('No such thing');
    expect(bad.errors[0].extensions.originalError.statusCode).toBe(404);
  });

  it('answers the list query and the find-one query from one batch', async () => {
    const app = await startApp();

    const [many, one] = await Promise.all([
      send(app, '{ items(ids: [1, 2]) { id } }'),
      send(app, '{ item(ids: [2, 3]) { id } }'),
    ]);

    expect(many).toEqual({ data: { items: [{ id: 1 }, { id: 2 }] } });
    expect(one).toEqual({ data: { item: { id: 2 } } });
    expect(batches).toHaveLength(1);
  });

  it('runs identical queries once and answers every client', async () => {
    const [first, second] = [await startApp(), await startApp()];

    const bodies = await Promise.all([
      send(first, '{ items(ids: [1]) { id } }'),
      send(second, '{ items(ids: [1]) { id } }'),
      send(first, '{ item(ids: [1]) { label } }'),
      send(second, '{ items(ids: [2]) { id } }'),
    ]);

    expect(bodies.map((body) => body.data)).toEqual([
      { items: [{ id: 1 }] },
      { items: [{ id: 1 }] },
      { item: { label: 'item 1' } },
      { items: [{ id: 2 }] },
    ]);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });

  it('merges requests by the key function when there is one', async () => {
    const app = await startApp();

    const bodies = await Promise.all(
      ['A', 'a', 'b'].map((mode) => send(app, `{ byKey(mode: "${mode}") }`)),
    );

    const [upper, lower, other] = bodies.map((body) => body.data.byKey);
    expect(upper).toEqual(lower);
    expect(other).toEqual(['b']);
    expect(batches.flat()).toHaveLength(2);
  });

  it('runs identical mutations once and answers every client', async () => {
    const app = await startApp();
    const create = () =>
      send(app, 'mutation { createItem(input: { label: "same" }) { id } }');

    const bodies = await Promise.all([create(), create()]);

    expect(bodies.map((body) => body.data.createItem.id)).toEqual([1, 1]);
    expect(batches.flat()).toHaveLength(1);
  });

  it('runs every mutation when the key function returns unique keys', async () => {
    const app = await startApp();
    const create = () =>
      send(app, 'mutation { createEach(input: { label: "same" }) }');

    const bodies = await Promise.all([create(), create()]);

    expect(bodies.map((body) => body.data.createEach).sort()).toEqual([1, 2]);
  });

  it('answers from the cache on every server until it expires', async () => {
    const [first, second] = [await startApp(), await startApp()];
    const fields = '{ id label createdAt }';
    const item = { id: 1, label: 'a', createdAt: createdAt.toISOString() };

    const filled = await send(first, `{ cached(mode: "a") ${fields} }`);
    const many = await send(second, `{ cached(mode: "a") ${fields} }`);
    const one = await send(second, `{ cachedOne(mode: "a") ${fields} }`);

    expect(filled).toEqual({ data: { cached: [item] } });
    expect(many).toEqual(filled);
    expect(one).toEqual({ data: { cachedOne: item } });
    expect(batches).toHaveLength(1);

    await send(first, '{ cached(mode: "b") { id } }');
    expect(batches).toHaveLength(2);

    await new Promise((resolve) => setTimeout(resolve, 600));
    const expired = await send(first, '{ cached(mode: "a") { id } }');
    expect(expired.data.cached).toEqual([{ id: 3 }]);
  });

  it('does not cache when the TTL function returns 0', async () => {
    const app = await startApp();

    await send(app, '{ cached(mode: "live") { id } }');
    const body = await send(app, '{ cached(mode: "live") { id } }');

    expect(body.data.cached).toEqual([{ id: 2 }]);
  });

  it('rejects a TTL that is not a whole number', async () => {
    const app = await startApp();

    const body = await send(app, '{ badTtl(mode: "a") }');

    expect(body.errors[0].message).toContain('ttlMs must be a whole');
    expect(batches).toHaveLength(0);
  });

  it('does not cache errors', async () => {
    const app = await startApp();

    await send(app, '{ cached(mode: "fail") { id } }');
    const body = await send(app, '{ cached(mode: "fail") { id } }');

    expect(body.errors[0].message).toBe('try again');
    expect(batches).toHaveLength(2);
  });

  describe('users', () => {
    const ana = { id: 1, role: 'user' };
    const ben = { id: 2, role: 'user' };

    it('gives each user their own answer to the same query', async () => {
      const app = await startApp();
      const senders = [ana, ben, undefined, ana];

      const bodies = await Promise.all(
        senders.map((user) => send(app, '{ whoAmI(mode: "live") }', user)),
      );

      expect(bodies.map((body) => body.data.whoAmI)).toEqual([
        '1 user',
        '2 user',
        'guest',
        '1 user',
      ]);
      // One batch, in which only Ana's two requests were merged.
      expect(batches.map((batch) => batch.length)).toEqual([3]);
    });

    it('keeps cached responses apart by user and by role', async () => {
      const app = await startApp();
      const admin = { ...ana, role: 'admin' };

      const answers: string[] = [];
      for (const user of [ana, ben, undefined, admin, ana]) {
        const body = await send(app, '{ whoAreWe(mode: "cache") }', user);
        answers.push(...body.data.whoAreWe);
      }

      expect(answers).toEqual([
        '1 user',
        '2 user',
        'guest',
        '1 admin',
        '1 user',
      ]);
      // The last answer came from the cache.
      expect(batches).toHaveLength(4);
    });

    it('keeps cached items apart by user, also inside one batch', async () => {
      const app = await startApp();
      const get = (user: object) =>
        send(app, '{ ownedItem(ids: [1], owner: "a") { id } }', user);

      await Promise.all([get(ana), get(ben)]);
      expect(batches.flat()).toHaveLength(2);

      await Promise.all([get(ana), get(ben)]);
      expect(batches.flat()).toHaveLength(2);

      await get({ id: 3 });
      expect(batches.flat()).toHaveLength(3);
    });

    it('runs the same mutation once for each user', async () => {
      const app = await startApp();
      const create = (user: object) =>
        send(
          app,
          'mutation { createItem(input: { label: "same" }) { id } }',
          user,
        );

      await Promise.all([create(ana), create(ben)]);

      expect(batches.flat()).toHaveLength(2);
    });

    it('merges all users and hides who asked when the key has no user', async () => {
      const app = await startApp();

      const bodies = await Promise.all(
        [ana, ben, undefined].map((user) =>
          send(app, '{ forEveryone(mode: "a") }', user),
        ),
      );

      expect(bodies.map((body) => body.data.forEveryone)).toEqual([
        ['null'],
        ['null'],
        ['null'],
      ]);
      expect(batches.flat()).toHaveLength(1);
    });

    it('lets the key decide who shares an answer', async () => {
      const app = await startApp();
      const users = [
        ana,
        ben,
        { id: 3, role: 'admin' },
        { id: 4, role: 'admin' },
      ];

      // The second round is answered from the cache.
      for (let round = 0; round < 2; round++) {
        const bodies = await Promise.all(
          users.map((user) => send(app, '{ perRole(mode: "a") }', user)),
        );
        expect(bodies.map((body) => body.data.perRole)).toEqual([
          ['of 1'],
          ['of 2'],
          ['all'],
          ['all'],
        ]);
      }
      expect(batches.flat()).toHaveLength(3);
    });

    it('lets the item key decide who shares an item', async () => {
      const app = await startApp();
      const labels: string[] = [];

      for (const user of [ana, ben, { id: 3, role: 'admin' }]) {
        const body = await send(app, '{ roleItems(ids: [1]) { label } }', user);
        labels.push(body.data.roleItems[0].label);
      }

      expect(labels).toEqual(['user', 'user', 'admin']);
      expect(batches).toHaveLength(2);
    });

    it('hides the user when only the item key forgets them', async () => {
      const app = await startApp();
      const labels: string[] = [];

      for (const user of [ana, ben]) {
        const body = await send(
          app,
          '{ publicItems(ids: [1]) { label } }',
          user,
        );
        labels.push(body.data.publicItems[0].label);
      }

      expect(labels).toEqual(['for undefined', 'for undefined']);
      expect(batches).toHaveLength(1);
    });

    it('never merges mutations of two users, whatever the key is', async () => {
      const app = await startApp();

      const bodies = await Promise.all(
        [ana, ben, ana].map((user) =>
          send(app, 'mutation { createOnce(input: { label: "same" }) }', user),
        ),
      );

      expect(bodies.map((body) => body.data.createOnce)).toEqual([1, 2, 1]);
    });

    it('rejects a user without an id', async () => {
      const app = await startApp();

      const body = await send(app, '{ whoAmI(mode: "live") }', { role: 'x' });

      expect(body.errors[0].message).toContain('without a plain `id`');
      expect(batches).toHaveLength(0);
    });
  });

  describe('relations', () => {
    it('fills lists and single values, each from one batch', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ parents(parentIds: [1, 2, 3]) { id children childCount } }',
        { id: 7 },
      );

      expect(body).toEqual({
        data: {
          parents: [
            { id: 1, children: ['1a of 7', '1b of 7'], childCount: 2 },
            { id: 2, children: [], childCount: 0 },
            { id: 3, children: ['3a of 7', '3b of 7'], childCount: 2 },
          ],
        },
      });
      expect(batches.map((batch) => batch.length)).toEqual([3, 3]);
    });

    it('gives null when nothing is found', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ parents(parentIds: [1, 2]) { firstChild } }',
      );

      expect(body.data.parents).toEqual([
        { firstChild: '1a of undefined' },
        { firstChild: null },
      ]);
    });

    it('does not run the query for a parent without a value', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ parents(parentIds: [0]) { children firstChild } }',
      );

      expect(body.data.parents).toEqual([{ children: [], firstChild: null }]);
      expect(batches).toHaveLength(0);
    });

    it('passes a list of values on', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ parents(parentIds: [5]) { items { id } } }',
      );

      expect(body.data.parents).toEqual([{ items: [{ id: 5 }, { id: 9 }] }]);
    });

    it('has the types of the queries in the schema', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ __type(name: "ParentItem") { fields { name type { kind ofType { kind name } } } } }',
      );

      expect(body.data.__type.fields).toEqual(
        expect.arrayContaining([
          {
            name: 'childCount',
            type: { kind: 'NON_NULL', ofType: { kind: 'SCALAR', name: 'Int' } },
          },
          {
            name: 'children',
            type: { kind: 'NON_NULL', ofType: { kind: 'LIST', name: null } },
          },
          { name: 'firstChild', type: { kind: 'SCALAR', ofType: null } },
        ]),
      );
    });
  });

  describe('clearing the cache', () => {
    const ana = { id: 1, role: 'user' };
    const ben = { id: 2, role: 'user' };

    it('clears one request, in every query with the key', async () => {
      const app = await startApp();
      const ask = async (mode: string) => {
        await send(app, `{ cached(mode: "${mode}") { id } }`, ana);
        await send(app, `{ counter(mode: "${mode}") }`, ben);
      };
      await ask('long a');
      await ask('long b');
      expect(batches).toHaveLength(4);

      await clearCache(modeKey, { mode: 'long a' });
      batches = [];
      await ask('long b');
      expect(batches).toHaveLength(0);
      await ask('long a');
      expect(batches).toHaveLength(2);
    });

    it('clears the request of one user when the key has the user', async () => {
      const app = await startApp();
      const ask = (user: object) =>
        send(app, '{ ownCounter(mode: "a") }', user);
      await ask(ana);
      await ask(ben);

      await clearCache(ownModeKey, { mode: 'a' }, ana);
      batches = [];
      await ask(ben);
      expect(batches).toHaveLength(0);
      const body = await ask(ana);
      expect(body.data.ownCounter).toEqual([1]);
      expect(batches).toHaveLength(1);
    });

    it('clears one item', async () => {
      const app = await startApp();
      const ask = () => send(app, '{ roleItems(ids: [1, 2]) { id } }', ana);
      await ask();

      await clearCache(roleItemKey, 1, {}, ana);
      await ask();

      expect(batches.flat().map(({ args }) => (args as ItemsArgs).ids)).toEqual(
        [[1, 2], [1]],
      );
    });

    it('clears many items at once, and nothing for an empty list', async () => {
      const app = await startApp();
      const ask = () => send(app, '{ roleItems(ids: [1, 2, 3]) { id } }', ana);
      await ask();

      await clearCacheMany(roleItemKey, []);
      await clearCacheMany(roleItemKey, [
        [1, {}, ana],
        [3, {}, ana],
      ]);
      await ask();

      expect(batches.flat().map(({ args }) => (args as ItemsArgs).ids)).toEqual(
        [
          [1, 2, 3],
          [1, 3],
        ],
      );
    });

    it('refuses a function that belongs to no cached query', async () => {
      await startApp();
      const args = { mode: 'a' };

      await expect(clearCache((a: BrokenArgs) => a.mode, args)).rejects.toThrow(
        'no cached query',
      );
      await expect(clearCache(uncachedKey, args)).rejects.toThrow(
        'no cached query',
      );
    });

    it('refuses to clear when no app is running', async () => {
      await expect(clearCache(modeKey, { mode: 'a' })).rejects.toThrow(
        'no app with BatchModule is running',
      );
    });
  });

  describe('item cache', () => {
    const owned = async (app: INestApplication, ids: number[], owner = 'a') => {
      const body = await send(
        app,
        `{ ownedItems(ids: [${ids}], owner: "${owner}") { label createdAt } }`,
      );
      return body.data.ownedItems.map((item: Item) => item.label);
    };
    const receivedIds = () =>
      batches.flat().map(({ args }) => (args as OwnedItemsArgs).ids);

    it('sends only the missing elements to the method, on every server', async () => {
      const [first, second] = [await startApp(), await startApp()];

      expect(await owned(first, [1, 2])).toEqual(['a 1', 'a 2']);
      expect(await owned(second, [3, 2, 1])).toEqual(['a 3', 'a 2', 'a 1']);
      expect(await owned(first, [1, 3])).toEqual(['a 1', 'a 3']);

      expect(receivedIds()).toEqual([[1, 2], [3]]);
    });

    it('shares elements with the find-one query', async () => {
      const app = await startApp();

      await owned(app, [1, 2]);
      const body = await send(
        app,
        '{ ownedItem(ids: [2], owner: "a") { id } }',
      );

      expect(body.data.ownedItem).toEqual({ id: 2 });
      expect(receivedIds()).toEqual([[1, 2]]);
    });

    it('keeps elements apart when another arg differs', async () => {
      const app = await startApp();

      expect(await owned(app, [1], 'a')).toEqual(['a 1']);
      expect(await owned(app, [1], 'b')).toEqual(['b 1']);
    });

    it('asks again for elements without items or with a TTL of 0', async () => {
      const app = await startApp();

      expect(await owned(app, [1, 7, 404])).toEqual(['a 1', 'a 7']);
      expect(await owned(app, [1, 7, 404])).toEqual(['a 1', 'a 7']);

      expect(receivedIds()).toEqual([
        [1, 7, 404],
        [7, 404],
      ]);
    });

    it('asks again when the time is up', async () => {
      const app = await startApp();

      await owned(app, [1]);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await owned(app, [1]);

      expect(receivedIds()).toEqual([[1], [1]]);
    });

    it('reports items that belong to no requested element', async () => {
      const app = await startApp();

      const body = await send(
        app,
        '{ ownedItems(ids: [1], owner: "wrong") { id } }',
      );

      expect(body.errors[0].message).toContain('matchBy returned 2');
    });

    it('refuses two caches on one query', () => {
      class TwoCaches {
        find(requests: BatchRequest<OwnedItemsArgs>[]) {
          return requests.map(({ key }) => ({ key, data: [] }));
        }
      }
      const decorate = BatchQuery(
        () => Item,
        () => OwnedItemsArgs,
        {
          ttlMs: 1,
          itemCache: { listArg: 'ids', matchBy: (item) => item.id, ttlMs: 1 },
        },
      );

      expect(() =>
        decorate(
          TwoCaches.prototype,
          'find',
          Object.getOwnPropertyDescriptor(TwoCaches.prototype, 'find')!,
        ),
      ).toThrow('use either ttlMs or itemCache');
    });
  });

  it.each(['items', 'item'])('applies guards to %s', async (query) => {
    const app = await startApp();

    const body = await send(app, `{ ${query}(ids: [403]) { id } }`);

    expect(body.errors[0].message).toBe('Forbidden resource');
    expect(batches).toHaveLength(0);
  });

  it.each(['items', 'item'])('validates the args of %s', async (query) => {
    const app = await startApp();

    const body = await send(app, `{ ${query}(ids: [1, 2, 3, 4]) { id } }`);

    expect(JSON.stringify(body.errors)).toContain(
      'ids must contain no more than 3 elements',
    );
    expect(batches).toHaveLength(0);
  });

  it.each([
    ['throw', 'database is down'],
    ['wrong key', "returned no response for this request's key"],
    ['hang', 'no batch result after 520 ms'],
  ])('reports a broken method (%s)', async (mode, message) => {
    const app = await startApp();
    const body = await send(app, `{ broken(mode: "${mode}") }`);
    expect(body.errors[0].message).toContain(message);
  });
});

import { setTimeout as sleep } from 'node:timers/promises';
import { Resolver } from '@nestjs/graphql';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BatchMutation, BatchQuery, type BatchRequest, clearCache } from '../src/index.js';
import { RedisConnections } from '../src/redis/redis-connections.js';
import { ModeArgs, newPrefix, redisOptions, redisUrl, startApp } from './support/start-app.js';
import { RedisProxy } from './support/redis-proxy.js';

const redis = new Redis(redisUrl);
afterAll(() => redis.disconnect());

// The nodes of a cluster are reached directly, not through a proxy.
describe.skipIf(redisOptions.cluster)('an app with `fallback`, while Redis is away', () => {
  let proxy: RedisProxy;
  let runs: string[];
  const bookKey = ({ mode }: ModeArgs) => mode;
  const titles = new Map<string, string>();

  @Resolver()
  class BooksResolver {
    @BatchQuery(() => String, () => ModeArgs, { key: bookKey, cacheTtlMs: 60_000 })
    book(requests: BatchRequest<ModeArgs>[]) {
      runs.push(requests.map(({ args }) => args.mode).toSorted().join());
      return requests.map(({ key, args }) => ({ key, data: titles.get(args.mode) ?? 'none' }));
    }

    @BatchMutation(() => String, () => ModeArgs)
    async rename(requests: BatchRequest<ModeArgs>[]) {
      for (const { args } of requests) {
        runs.push(`rename ${args.mode}`);
        titles.set(args.mode, 'new');
        await clearCache(bookKey, args);
      }
      return requests.map(({ key, args }) => ({ key, data: args.mode }));
    }
  }
  const start = (settings = {}) => startApp([BooksResolver], {
    redis: proxy.options,
    fallback: true,
    timeoutMs: 15_000,
    ...settings,
  });

  beforeEach(async () => {
    titles.clear();
    runs = [];
    proxy = new RedisProxy();
    await proxy.open();
  });
  afterEach(() => proxy.close());

  it('batches queries and mutations in memory, and clears the cache later', async () => {
    const prefix = newPrefix();
    const { app, ask } = await start({ prefix });
    titles.set('a', 'old');
    expect(await ask('{ book(mode: "a") }')).toBe('old');
    await proxy.close();
    // A mutation that is sent before the server notices it would fail.
    const connections = app.get(RedisConnections, { strict: false });
    while (connections.isReady) await sleep(10);

    // The first ones wait until it is clear that Redis is away.
    expect(await ask('mutation { rename(mode: "a") }')).toBe('a');
    const begin = performance.now();
    runs = [];
    expect(await Promise.all([ask('{ book(mode: "a") }'), ask('{ book(mode: "b") }')])).toEqual(['new', 'none']);
    expect(performance.now() - begin).toBeLessThan(500);
    expect(runs).toEqual(['a,b']);
    // Redis was not reached: it has the old title.
    const cached = await redis.get(`${prefix}:cache:BooksResolver.book:a`);
    expect(Buffer.from(cached!, 'base64').toString()).toContain('old');

    await proxy.open();
    while ((await redis.get(`${prefix}:cache:BooksResolver.book:a`)) === cached) await sleep(20);
    expect(await ask('{ book(mode: "a") }')).toBe('new');
    // Redis is used again.
    while ((await redis.get(`${prefix}:cache:BooksResolver.book:a`))?.startsWith('cleared:')) {
      await ask('{ book(mode: "a") }');
    }
  }, 20_000);

  it('never runs a mutation in memory that was sent to Redis', async () => {
    const { ask } = await start();
    proxy.freeze();
    const sent = ask('mutation { rename(mode: "sent") }');
    await sleep(100);
    await proxy.close();
    const waiting = ask('mutation { rename(mode: "waiting") }');
    expect(await sent).toContain('lost the connection to Redis');
    expect(await waiting).toBe('waiting');
    expect(runs.filter((run) => run.startsWith('rename'))).toEqual(['rename waiting']);
  }, 20_000);

  it('answers a query from memory that was on its way, before its command fails', async () => {
    const { app, ask } = await start();
    const { commands } = app.get(RedisConnections, { strict: false });
    let fail = (_error: Error) => {};
    commands.evalsha = () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      });
    const answer = ask('{ book(mode: "Dune") }');
    await sleep(100);
    await proxy.close();
    const begin = performance.now();
    expect(await answer).toBe('none');
    expect(performance.now() - begin).toBeLessThan(3_000);
    fail(new Error('Connection is closed'));
    await sleep(300);
    expect(runs).toEqual(['Dune']);
  }, 20_000);

  it('answers a query from memory that waits in Redis, and can stop', async () => {
    @Resolver()
    class SlowResolver {
      @BatchQuery(() => String, () => ModeArgs, { maxWaitMs: 500 })
      slow(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key, args }) => ({ key, data: args.mode }));
      }
    }
    const { app, ask } = await startApp([SlowResolver], { redis: proxy.options, fallback: true, timeoutMs: 15_000 });
    const answer = ask('{ slow(mode: "Dune") }');
    await sleep(100);
    await proxy.close();
    const begin = performance.now();
    expect(await answer).toBe('Dune');
    expect(performance.now() - begin).toBeLessThan(3_000);

    // The batch in Redis can't be taken now, but the server doesn't wait for it.
    const stop = performance.now();
    await app.close();
    expect(performance.now() - stop).toBeLessThan(1_000);
  }, 20_000);

  it('stops looking for Redis when the app closes', async () => {
    await proxy.close();
    const connections = new RedisConnections(proxy.options);
    const search = connections.connect(Infinity);
    await sleep(300);
    connections.close();
    await expect(search).rejects.toThrow();
  });

  it('starts without Redis, and shares its batches when Redis is there', async () => {
    await proxy.close();
    const prefix = newPrefix();
    const { app, ask } = await start({ prefix });
    expect(await ask('{ book(mode: "a") }')).toBe('none');
    await proxy.open();
    const other = await start({ prefix, redis: redisOptions });
    const connections = app.get(RedisConnections, { strict: false });
    while (!connections.areBothReady) await sleep(10);
    for (let round = 0; round < 3; round++) {
      runs = [];
      const answers = Promise.all([ask(`{ book(mode: "x${round}") }`), other.ask(`{ book(mode: "y${round}") }`)]);
      expect(await answers).toEqual(['none', 'none']);
    }
    expect(runs).toEqual(['x2,y2']);
  }, 20_000);
});

import { setTimeout as sleep } from 'node:timers/promises';
import { Resolver } from '@nestjs/graphql';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BatchMutation, BatchQuery, type BatchRequest, clearCache } from '../src/index.js';
import { createClient } from '../src/redis/create-client.js';
import { ModeArgs, newPrefix, redisOptions, redisUrl, startApp } from './support/start-app.js';
import { RedisProxy } from './support/redis-proxy.js';

const redis = new Redis(redisUrl);
afterAll(() => redis.disconnect());

it('never sends the queue scripts and pings together with others', () => {
  const { options } = createClient({ autoPipeliningIgnoredCommands: ['get'] });
  expect(options.autoPipeliningIgnoredCommands).toEqual(['evalsha', 'eval', 'ping', 'get']);
});

// The nodes of a cluster are reached directly, not through a proxy.
describe.skipIf(redisOptions.cluster)('while Redis is away', () => {
  let proxy: RedisProxy;
  let runs: string[];

  beforeEach(async () => {
    runs = [];
    proxy = new RedisProxy();
    await proxy.open();
  });
  afterEach(() => proxy.close());

  const toAnswers = (requests: BatchRequest<ModeArgs>[]) => requests.map(({ key, args }) => {
    runs.push(args.mode);
    return { key, data: args.mode };
  });

  it('sends an answer that it could not cache', async () => {
    @Resolver()
    class BooksResolver {
      @BatchQuery(() => String, () => ModeArgs, { cacheTtlMs: 5_000 })
      async book(requests: BatchRequest<ModeArgs>[]) {
        await proxy.close();
        return toAnswers(requests);
      }
    }
    const { ask } = await startApp([BooksResolver], { redis: proxy.options });
    const start = performance.now();
    expect(await ask('{ book(mode: "Dune") }')).toBe('Dune');
    expect(performance.now() - start).toBeLessThan(1_500);
  });

  it('asks again for a query that Redis lost', async () => {
    @Resolver()
    class BooksResolver {
      @BatchQuery(() => String, () => ModeArgs, { maxWaitMs: 300 })
      book(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    const prefix = newPrefix();
    const { ask } = await startApp([BooksResolver], { prefix, redis: proxy.options });
    const answer = ask('{ book(mode: "Dune") }');
    await sleep(100);
    await proxy.close();
    expect(await redis.del(`${prefix}:queue:BooksResolver.book`)).toBe(1);
    await proxy.open();
    expect(await answer).toBe('Dune');
    expect(runs).toEqual(['Dune']);
  });

  it('sends a query again that was on its way', async () => {
    @Resolver()
    class BooksResolver {
      @BatchQuery(() => String, () => ModeArgs)
      book(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    const { ask } = await startApp([BooksResolver], { redis: proxy.options });
    proxy.freeze();
    const answer = ask('{ book(mode: "Dune") }');
    await sleep(100);
    await proxy.close();
    await sleep(300);
    await proxy.open();
    expect(await answer).toBe('Dune');
  });

  it('fails a mutation that was on its way soon, and does not send it again', async () => {
    @Resolver()
    class BooksResolver {
      @BatchMutation(() => String, () => ModeArgs)
      addBook(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    const { ask } = await startApp([BooksResolver], { redis: proxy.options, timeoutMs: 10_000 });
    proxy.freeze();
    const answer = ask('mutation { addBook(mode: "Dune") }');
    await sleep(100);
    await proxy.close();
    const start = performance.now();
    expect(await answer).toBe('BooksResolver.addBook: lost the connection to Redis, the request may still have run');
    expect(performance.now() - start).toBeLessThan(2_000);
    await proxy.open();
    expect(await ask('mutation { addBook(mode: "Emma") }')).toBe('Emma');
    expect(runs).toEqual(['Emma']);
  });

  it('answers another server after a longer outage', async () => {
    let isRunning = false;
    @Resolver()
    class BooksResolver {
      @BatchMutation(() => String, () => ModeArgs, { maxWaitMs: 200 })
      async addBook(requests: BatchRequest<ModeArgs>[]) {
        isRunning = true;
        await sleep(300);
        return toAnswers(requests);
      }
    }
    const prefix = newPrefix();
    const settings = { prefix, timeoutMs: 10_000 };
    // The first server starts the batch, so it runs it.
    const first = await startApp([BooksResolver], { ...settings, redis: proxy.options });
    const second = await startApp([BooksResolver], settings);
    const own = first.ask('mutation { addBook(mode: "Dune") }');
    await sleep(50);
    const other = second.ask('mutation { addBook(mode: "Emma") }');
    while (!isRunning) await sleep(10);
    await proxy.close();
    expect(await own).toBe('Dune');
    await sleep(3_500);
    await proxy.open();
    expect(await other).toBe('Emma');
    expect(runs).toEqual(['Dune', 'Emma']);
  }, 15_000);

  it('does not wait long to clear the cache', async () => {
    const bookKey = ({ mode }: ModeArgs) => mode;
    @Resolver()
    class BooksResolver {
      @BatchQuery(() => String, () => ModeArgs, { key: bookKey, cacheTtlMs: 5_000 })
      book(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    await startApp([BooksResolver], { redis: proxy.options });
    proxy.freeze();
    const start = performance.now();
    await expect(clearCache(bookKey, { mode: 'Dune' })).rejects.toThrow("Can't clear the cache");
    await proxy.close();
    await expect(clearCache(bookKey, { mode: 'Dune' })).rejects.toThrow("Can't clear the cache");
    expect(performance.now() - start).toBeLessThan(8_000);
  }, 15_000);

  it('sends what waited when Redis is back, but not for clients that gave up', async () => {
    @Resolver()
    class BooksResolver {
      @BatchMutation(() => String, () => ModeArgs)
      addBook(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }

      @BatchQuery(() => String, () => ModeArgs)
      book(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    const { ask } = await startApp([BooksResolver], { redis: proxy.options, timeoutMs: 1_000 });
    await proxy.close();
    await sleep(100);
    expect(await ask('mutation { addBook(mode: "Dune") }')).toContain('no batch result');
    const waiting = Promise.all([ask('mutation { addBook(mode: "Emma") }'), ask('{ book(mode: "Ulysses") }')]);
    await sleep(50);
    await proxy.open();
    expect(await waiting).toEqual(['Emma', 'Ulysses']);
    await sleep(200);
    expect(runs.sort()).toEqual(['Emma', 'Ulysses']);
  });

  it('clears the cache of a Redis that refuses to write, such as a full one', async () => {
    const bookKey = ({ mode }: ModeArgs) => mode;
    @Resolver()
    class BooksResolver {
      @BatchQuery(() => String, () => ModeArgs, { key: bookKey, cacheTtlMs: 60_000 })
      book(requests: BatchRequest<ModeArgs>[]) {
        return toAnswers(requests);
      }
    }
    // Other tests use the same Redis, so only this user can't write.
    const username = newPrefix();
    await redis.acl('SETUSER', username, 'on', '>secret', '~*', '&*', '+@all');
    const url = new URL(redisUrl);
    url.username = username;
    url.password = 'secret';
    try {
      const { ask } = await startApp([BooksResolver], { redis: { url: url.href } });
      await ask('{ book(mode: "Dune") }');
      await ask('{ book(mode: "Dune") }');
      expect(runs).toEqual(['Dune']);
      await redis.acl('SETUSER', username, '-set');
      await clearCache(bookKey, { mode: 'Dune' });
      await ask('{ book(mode: "Dune") }');
      expect(runs).toEqual(['Dune', 'Dune']);
    } finally {
      await redis.acl('DELUSER', username);
    }
  });
});

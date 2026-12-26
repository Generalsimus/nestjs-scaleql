import { setTimeout as sleep } from 'node:timers/promises';
import { Resolver } from '@nestjs/graphql';
import { describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest } from '../src/index.js';
import { MemoryCache } from '../src/memory/memory-cache.js';
import { ModeArgs, startApp } from './support/start-app.js';

const same = (message: string) => message;

/** An entry of 1,000 bytes, with the 200 that every entry counts. */
const entryOf = (key: string, message = 'x'.repeat(800 - `q:${key}`.length)) => ({
  key,
  message,
  ttlMs: 10_000,
});

describe('the cache in memory', () => {
  const keysIn = async (cache: MemoryCache, keys: string[]) => [...(await cache.read('q', keys, same)).keys()];

  it('forgets a value when its time is up', async () => {
    const cache = new MemoryCache();
    await cache.write('q', [{ key: 'short', message: 'a', ttlMs: 30 }, entryOf('long')], performance.now());
    expect(await keysIn(cache, ['short', 'long'])).toEqual(['short', 'long']);
    await sleep(40);
    expect(await keysIn(cache, ['short', 'long'])).toEqual(['long']);
  });

  it('removes what was not used for the longest time when it is full', async () => {
    const cache = new MemoryCache(3_000);
    await cache.write('q', [entryOf('a'), entryOf('b'), entryOf('c')], performance.now());
    await keysIn(cache, ['a']);
    await cache.write('q', [entryOf('d')], performance.now());
    const kept = await keysIn(cache, ['a', 'b', 'c', 'd']);
    expect(kept).toEqual(['a', 'd']);
  });

  it('counts a value that is written again once', async () => {
    const cache = new MemoryCache(3_000);
    for (let round = 0; round < 10; round++) {
      await cache.write('q', [entryOf('a'), entryOf('b')], performance.now());
    }
    expect(await keysIn(cache, ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('keeps the others when a value is too big', async () => {
    const cache = new MemoryCache(3_000);
    await cache.write('q', [entryOf('a'), entryOf('big', 'x'.repeat(3_000))], performance.now());
    expect(await keysIn(cache, ['a', 'big'])).toEqual(['a']);
  });

  it('deletes keys in the namespaces it is given', async () => {
    const cache = new MemoryCache();
    for (const namespace of ['q', 'other']) await cache.write(namespace, [entryOf('a'), entryOf('b')], performance.now());
    await cache.delete(['q'], ['a']);
    expect(await keysIn(cache, ['a', 'b'])).toEqual(['b']);
    expect((await cache.read('other', ['a'], same)).size).toBe(1);
  });
});

describe('an app without Redis', () => {
  it('batches and caches, and shares nothing with other servers', async () => {
    const batches: string[][] = [];
    @Resolver()
    class WordsResolver {
      @BatchQuery(() => [String], () => ModeArgs, { cacheTtlMs: 10_000 })
      words(requests: BatchRequest<ModeArgs>[]) {
        batches.push(requests.map(({ args }) => args.mode));
        return requests.map(({ key, args }) => ({ key, data: [args.mode] }));
      }
    }
    const options = { redis: false, prefix: 'same' } as const;
    const first = await startApp([WordsResolver], options);
    const second = await startApp([WordsResolver], options);

    const both = '{ a: words(mode: "a") b: words(mode: "b") }';
    expect(await first.ask(both)).toEqual(['a']);
    expect(await first.ask(both)).toEqual(['a']);
    expect(batches).toEqual([['a', 'b']]);

    expect(await second.ask('{ words(mode: "a") }')).toEqual(['a']);
    expect(batches).toEqual([['a', 'b'], ['a']]);
  });
});

import { setTimeout as sleep } from 'node:timers/promises';
import { Resolver } from '@nestjs/graphql';
import { beforeEach, describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, clearCache } from '../src/index.js';
import { IdsArgs, ModeArgs, startApp } from './support/start-app.js';

describe('clearing the cache while a batch is running', () => {
  const titleKey = ({ mode }: ModeArgs) => mode;
  const bookKey = (id: number) => `book:${id}`;
  let title: string;
  let runs: number;
  /** How long a batch still runs after it read the title. */
  let runMs: number;

  beforeEach(() => {
    title = 'old';
    runs = 0;
    runMs = 0;
  });

  const readTitle = async () => {
    runs++;
    const found = title;
    await sleep(runMs);
    return found;
  };

  @Resolver()
  class BooksResolver {
    @BatchQuery(() => String, () => ModeArgs, { key: titleKey, cacheTtlMs: 60_000 })
    async title(requests: BatchRequest<ModeArgs>[]) {
      const data = await readTitle();
      return requests.map(({ key }) => ({ key, data }));
    }

    @BatchQuery(() => [String], () => IdsArgs, {
      itemCache: { listArg: 'ids', matchBy: (item) => Number(item.split(' ')[0]), key: bookKey, ttlMs: 60_000 },
    })
    async books(requests: BatchRequest<IdsArgs>[]) {
      const found = await readTitle();
      return requests.map(({ key, args }) => ({ key, data: args.ids.map((id) => `${id} ${found}`) }));
    }
  }

  it.each([
    ['an answer', '{ title(mode: "a") }', () => clearCache(titleKey, { mode: 'a' }), 'old', 'new'],
    ['an item', '{ books(ids: [1]) }', () => clearCache(bookKey, 1), ['1 old'], ['1 new']],
  ])('never caches the old data of %s', async (_name, query, clear, oldAnswer, newAnswer) => {
    const { ask } = await startApp([BooksResolver]);
    runMs = 200;
    const early = ask(query);
    while (runs === 0) await sleep(5);
    title = 'new';
    await clear();
    expect(await early).toEqual(oldAnswer);

    runMs = 0;
    // Read after the change, so it is cached again.
    expect(await ask(query)).toEqual(newAnswer);
    expect(await ask(query)).toEqual(newAnswer);
    expect(runs).toBe(2);
  });

  it('caches again after each of several clears', async () => {
    const { ask } = await startApp([BooksResolver]);
    for (const next of ['Dune', 'Emma', 'Ulysses']) {
      title = next;
      await clearCache(titleKey, { mode: 'a' });
      runs = 0;
      expect(await ask('{ title(mode: "a") }')).toBe(next);
      expect(await ask('{ title(mode: "a") }')).toBe(next);
      expect(runs).toBe(1);
    }
  });
});

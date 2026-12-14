import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { Resolver } from '@nestjs/graphql';
import { describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest, type BatchResponse, clearCache } from '../src/index.js';
import { IdsArgs, ModeArgs, isMemory, newPrefix, startApp } from './support/start-app.js';

const modeKey = ({ mode }: ModeArgs, user: { id: number } | null) => `${user?.id}:${mode}`;

/** A resolver that fails every time and says how often it ran. */
function createResolver() {
  const runs = { count: 0 };
  const fail = (requests: BatchRequest<ModeArgs>[]): BatchResponse<string[]>[] => {
    runs.count++;
    if (requests.some(({ args }) => args.mode === 'throw')) {
      throw new Error(`thrown ${runs.count}`);
    }
    return requests.map(({ key, args: { mode } }) => ({
      key,
      error: mode === 'missing' ? new NotFoundException(`missing ${runs.count}`) : new Error(`failed ${runs.count}`),
    }));
  };

  @Resolver()
  class FailingResolver {
    @BatchQuery(() => [String], () => ModeArgs, { key: modeKey, cacheTtlMs: 5_000 })
    byDefault(requests: BatchRequest<ModeArgs>[]) {
      return fail(requests);
    }

    @BatchQuery(() => [String], () => ModeArgs, {
      cacheTtlMs: ({ mode }) => (mode === 'live' ? 0 : 5_000),
      errorTtlMs: 5_000,
    })
    always(requests: BatchRequest<ModeArgs>[]) {
      return fail(requests);
    }

    @BatchQuery(() => [String], () => ModeArgs, {
      cacheTtlMs: 5_000,
      errorTtlMs: (error) => (error instanceof NotFoundException ? 300 : 0),
    })
    onlyMissing(requests: BatchRequest<ModeArgs>[]) {
      return fail(requests);
    }

    @BatchQuery(() => [String], () => ModeArgs, {
      cacheTtlMs: 5_000,
      errorTtlMs: () => NaN,
    })
    wrongTime(requests: BatchRequest<ModeArgs>[]) {
      return fail(requests);
    }

    @BatchQuery(() => [String], () => ModeArgs)
    uncached(requests: BatchRequest<ModeArgs>[]) {
      return fail(requests);
    }
  }
  return { FailingResolver, runs };
}

describe('errorTtlMs', () => {
  it('does not cache errors unless it is set', async () => {
    const { ask } = await startApp([createResolver().FailingResolver]);
    expect(await ask('{ byDefault(mode: "a") }')).toBe('failed 1');
    expect(await ask('{ byDefault(mode: "a") }')).toBe('failed 2');
  });

  it.skipIf(isMemory)('caches a returned error on every server', async () => {
    const { FailingResolver } = createResolver();
    const prefix = newPrefix();
    const first = await startApp([FailingResolver], { prefix });
    const second = await startApp([FailingResolver], { prefix });
    expect(await first.ask('{ always(mode: "a") }')).toBe('failed 1');
    expect(await second.ask('{ always(mode: "a") }')).toBe('failed 1');
  });

  it('never caches a thrown error', async () => {
    const { ask } = await startApp([createResolver().FailingResolver]);
    expect(await ask('{ always(mode: "throw") }')).toBe('thrown 1');
    expect(await ask('{ always(mode: "throw") }')).toBe('thrown 2');
  });

  it('can be chosen by the error, and ends', async () => {
    const { ask } = await startApp([createResolver().FailingResolver]);
    expect(await ask('{ onlyMissing(mode: "missing") }')).toBe('missing 1');
    expect(await ask('{ onlyMissing(mode: "missing") }')).toBe('missing 1');
    expect(await ask('{ onlyMissing(mode: "other") }')).toBe('failed 2');
    expect(await ask('{ onlyMissing(mode: "other") }')).toBe('failed 3');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(await ask('{ onlyMissing(mode: "missing") }')).toBe('missing 4');
  });

  it('takes the default of the module, only where data is cached', async () => {
    const { ask } = await startApp([createResolver().FailingResolver], {
      errorTtlMs: 5_000,
    });
    expect(await ask('{ byDefault(mode: "a") }')).toBe('failed 1');
    expect(await ask('{ byDefault(mode: "a") }')).toBe('failed 1');
    expect(await ask('{ uncached(mode: "a") }')).toBe('failed 2');
    expect(await ask('{ uncached(mode: "a") }')).toBe('failed 3');
    expect(await ask('{ always(mode: "live") }')).toBe('failed 4');
    expect(await ask('{ always(mode: "live") }')).toBe('failed 5');
    expect(await ask('{ onlyMissing(mode: "other") }')).toBe('failed 6');
    expect(await ask('{ onlyMissing(mode: "other") }')).toBe('failed 7');
  });

  it('keeps the errors of users apart, and clearCache clears them', async () => {
    const { ask } = await startApp([createResolver().FailingResolver], {
      errorTtlMs: 5_000,
    });
    const [ana, ben] = [{ id: 1 }, { id: 2 }];
    expect(await ask('{ byDefault(mode: "a") }', ana)).toBe('failed 1');
    expect(await ask('{ byDefault(mode: "a") }', ben)).toBe('failed 2');
    await clearCache(modeKey, { mode: 'a' }, ana);
    expect(await ask('{ byDefault(mode: "a") }', ana)).toBe('failed 3');
    expect(await ask('{ byDefault(mode: "a") }', ben)).toBe('failed 2');
  });

  it('still shows the error when the time is wrong', async () => {
    const { ask } = await startApp([createResolver().FailingResolver]);
    expect(await ask('{ wrongTime(mode: "a") }')).toBe('failed 1');
    expect(await ask('{ wrongTime(mode: "a") }')).toBe('failed 2');
  });

  it('is refused where nothing is cached', () => {
    const decorate = (options: object) => () => {
      class SomeResolver {
        @BatchQuery(() => [String], () => IdsArgs, options)
        find(requests: BatchRequest<IdsArgs>[]) {
          return requests.map(({ key }) => ({ key, data: [] }));
        }
      }
      return SomeResolver;
    };
    expect(decorate({ errorTtlMs: 5 })).toThrow('errorTtlMs needs cacheTtlMs');
    expect(decorate({ cacheTtlMs: 5, errorTtlMs: 0.5 })).toThrow('SomeResolver.find: errorTtlMs must be a whole number');
    expect(decorate({ cacheTtlMs: -1 })).toThrow('cacheTtlMs must be a whole number');
    // The old name.
    expect(decorate({ ttlMs: 5 })).toThrow('SomeResolver.find: ttlMs is now called cacheTtlMs');
  });
});

describe('unusual errors and data', () => {
  @Resolver()
  class OddResolver {
    @BatchQuery(() => [String], () => ModeArgs)
    odd(requests: BatchRequest<ModeArgs>[]) {
      if (requests.some(({ args }) => args.mode === 'bare')) {
        throw Object.assign(Object.create(null), { reason: 'bare object' });
      }
      return requests.map(({ key, args: { mode } }) => {
        const answers: Record<string, object> = {
          text: { error: 'plain text' },
          details: {
            error: new BadGatewayException({ message: 'no', retry() {} }),
          },
          data: { data: [() => 'a function'] },
        };
        return { key, data: ['fine'], ...answers[mode] };
      });
    }
  }

  it.each([
    ['text', 'plain text'],
    ['details', 'no'],
    ['data', "the data can't be sent"],
  ])('fails only the request with bad %s', async (mode, message) => {
    const { ask } = await startApp([OddResolver]);
    const [bad, good] = await Promise.all([
      ask(`{ odd(mode: "${mode}") }`),
      ask('{ odd(mode: "good") }'),
    ]);
    expect(bad).toContain(message);
    expect(good).toEqual(['fine']);
  });

  it('survives a thrown object that has no text', async () => {
    const { ask } = await startApp([OddResolver]);
    expect(await ask('{ odd(mode: "bare") }')).toContain('bare object');
  });
});

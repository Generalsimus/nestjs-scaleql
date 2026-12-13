import { randomUUID } from 'node:crypto';
import type { Type } from '@nestjs/common';
import { ArgsType, Field, Int, ObjectType, Resolver } from '@nestjs/graphql';
import { describe, expect, it } from 'vitest';
import {
  BatchMutation,
  type BatchMutationOptions,
  BatchQuery,
  type BatchQueryOptions,
  type BatchRequest,
} from '../src/index.js';
import { IdsArgs, newPrefix, startApp } from './support/start-app.js';

@ObjectType()
class Note {
  @Field(() => Int)
  id: number;

  @Field()
  owner: string;
}

@ArgsType()
class AddArgs {
  @Field()
  token: string;
}

const users = [undefined, { id: 1 }, { id: 2 }, { id: 3 }];
const ownerOf = (user?: { id: string | number } | null) =>
  user ? `user ${user.id}` : 'everyone';

/** Three servers with the same resolver. */
const startServers = async (createResolver: () => Type) => {
  const prefix = newPrefix();
  const servers = [1, 2, 3].map(() => startApp([createResolver()], { prefix }));
  return Promise.all(servers);
};

describe('every option, on three servers', () => {
  const ownKey = ({ ids }: IdsArgs, user: { id: string | number } | null) =>
    `${user?.id}:${ids.join()}`;
  const item = { listArg: 'ids', matchBy: ({ id }: Note) => id } as const;

  const queries: [
    string,
    BatchQueryOptions<IdsArgs, Note>,
    { isPublic: boolean }?,
  ][] = [
    ['no options', {}],
    ['maxWaitMs 0', { maxWaitMs: 0 }],
    ['maxBatchWeight 1', { maxBatchWeight: 1 }],
    ['weight', { weight: ({ ids }) => ids.length, maxBatchWeight: 5 }],
    ['key with the user', { key: ownKey }],
    [
      'key without the user',
      { key: ({ ids }) => ids.join() },
      { isPublic: true },
    ],
    ['ttlMs', { ttlMs: 5_000 }],
    ['ttlMs and key', { ttlMs: 5_000, key: ownKey }],
    ['ttlMs function', { ttlMs: ({ ids }) => (ids.includes(1) ? 5_000 : 0) }],
    ['errorTtlMs', { ttlMs: 5_000, errorTtlMs: 5_000 }],
    ['errorTtlMs function', { ttlMs: 5_000, errorTtlMs: () => 5_000 }],
    ['itemCache', { itemCache: { ...item, ttlMs: 5_000 } }],
    [
      'itemCache ttlMs function',
      { itemCache: { ...item, ttlMs: (id) => (id % 2 ? 5_000 : 0) } },
    ],
    [
      'itemCache key with the user',
      {
        itemCache: {
          ...item,
          ttlMs: 5_000,
          key: (id, _otherArgs, user) => `${user?.id}:${id}`,
        },
      },
    ],
    [
      'itemCache key without the user',
      { itemCache: { ...item, ttlMs: 5_000, key: (id) => `${id}` } },
      { isPublic: true },
    ],
    [
      'itemCache, weight and key',
      {
        key: ownKey,
        weight: ({ ids }) => ids.length,
        maxBatchWeight: 4,
        itemCache: { ...item, ttlMs: 5_000 },
      },
    ],
  ];

  it.each(queries)('query with %s', async (_name, options, expected) => {
    const servers = await startServers(() => {
      @Resolver(() => Note)
      class NotesResolver {
        @BatchQuery(() => Note, () => IdsArgs, { ...options, findOne: 'note' })
        notes(requests: BatchRequest<IdsArgs>[]) {
          return requests.map(({ key, args: { ids }, user }) =>
            ids.includes(13)
              ? { key, error: new Error(`13 of ${ownerOf(user)}`) }
              : { key, data: ids.map((id) => ({ id, owner: ownerOf(user) })) },
          );
        }
      }
      return NotesResolver;
    });

    // The second round finds answers in the cache, where there is one.
    for (let round = 0; round < 2; round++) {
      const checks = users.flatMap((user) => {
        const owner = expected?.isPublic ? 'everyone' : ownerOf(user);
        return [[1], [1, 2], [2, 3], [3], [13]].flatMap((ids, index) => {
          const { ask } = servers[(index + round) % servers.length];
          const notes = ids.map((id) => ({ id, owner }));
          const error = `13 of ${owner}`;
          const failed = ids.includes(13);
          return [
            ask(`{ notes(ids: [${ids}]) { id owner } }`, user).then((answer) =>
              expect(answer).toEqual(failed ? error : notes),
            ),
            ask(`{ note(ids: [${ids}]) { id owner } }`, user).then((answer) =>
              expect(answer).toEqual(failed ? error : notes[0]),
            ),
          ];
        });
      });
      await Promise.all(checks);
    }
  });

  const mutations: [
    string,
    BatchMutationOptions<AddArgs>,
    { merges: boolean },
  ][] = [
    ['no options', { maxWaitMs: 200 }, { merges: true }],
    ['key', { maxWaitMs: 200, key: ({ token }) => token }, { merges: true }],
    ['a random key', { key: () => randomUUID() }, { merges: false }],
    [
      'weight',
      { key: () => randomUUID(), weight: () => 2, maxBatchWeight: 5 },
      { merges: false },
    ],
    [
      'maxWaitMs 0',
      { key: () => randomUUID(), maxWaitMs: 0 },
      { merges: false },
    ],
  ];

  it.each(mutations)('mutation with %s', async (_name, options, { merges }) => {
    const runs: string[] = [];
    const servers = await startServers(() => {
      @Resolver()
      class AddResolver {
        @BatchMutation(() => String, () => AddArgs, options)
        add(requests: BatchRequest<AddArgs>[]) {
          return requests.map(({ key, args: { token }, user }) => {
            const data = `${token} of ${ownerOf(user)}`;
            runs.push(data);
            return { key, data };
          });
        }
      }
      return AddResolver;
    });

    // Every user sends the same mutation to each server.
    const answers = users.flatMap((user) =>
      servers.map(async ({ ask }) => {
        const answer = await ask('mutation { add(token: "a") }', user);
        expect(answer).toBe(`a of ${ownerOf(user)}`);
      }),
    );
    await Promise.all(answers);
    expect(new Set(runs).size).toBe(users.length);
    expect(runs).toHaveLength(users.length * (merges ? 1 : servers.length));
  });
});

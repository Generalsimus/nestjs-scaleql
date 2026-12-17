import { type AddressInfo, connect, createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { Resolver } from '@nestjs/graphql';
import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';
import { RedisConnections } from '../src/redis/redis-connections.js';
import { Transport } from '../src/storage/transport.js';
import { BatchMutation, BatchQuery, type BatchRequest } from '../src/index.js';
import { ModeArgs, newPrefix, redisOptions, redisUrl, startApp } from './support/start-app.js';

const redis = new Redis(redisUrl);
afterAll(() => redis.disconnect());

/** Cuts the connections with this name, as a network problem would. */
const cutConnections = async (name: string) => {
  const clients = String(await redis.client('LIST')).split('\n');
  for (const client of clients) {
    const id = / name=(\S*)/.exec(client)?.[1] === name && /id=(\d+)/.exec(client);
    if (id) await redis.client('KILL', 'ID', Number(id[1]));
  }
};

describe('several servers', () => {
  it('starts a new wait for each batch, whoever asks', async () => {
    const batches: number[] = [];
    @Resolver()
    class TimedResolver {
      @BatchQuery(() => [String], () => ModeArgs, { maxWaitMs: 300 })
      timed(requests: BatchRequest<ModeArgs>[]) {
        batches.push(requests.length);
        return requests.map(({ key }) => ({ key, data: ['ok'] }));
      }
    }
    const prefix = newPrefix();
    const servers = [
      await startApp([TimedResolver], { prefix }),
      await startApp([TimedResolver], { prefix }),
      await startApp([TimedResolver], { prefix }),
    ];
    // One request every 50 ms, in turns, for 3 full waits and a bit.
    const answers: Promise<unknown>[] = [];
    for (let index = 0; index < 20; index++) {
      answers.push(servers[index % 3].ask(`{ timed(mode: "${index}") }`));
      await sleep(50);
    }
    await Promise.all(answers);
    expect(batches.length).toBeLessThanOrEqual(4);
  });

  it('gets the answers from another server at once', async () => {
    @Resolver()
    class QuickResolver {
      @BatchQuery(() => [String], () => ModeArgs, { maxWaitMs: 50 })
      quick(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key, args }) => ({ key, data: [args.mode] }));
      }
    }
    const prefix = newPrefix();
    const first = await startApp([QuickResolver], { prefix });
    const second = await startApp([QuickResolver], { prefix });
    for (let round = 0; round < 3; round++) {
      // The batch of the first server answers the second one through Redis.
      const own = first.ask(`{ quick(mode: "a${round}") }`);
      const start = performance.now();
      expect(await second.ask(`{ quick(mode: "b${round}") }`)).toEqual([`b${round}`]);
      expect(performance.now() - start).toBeLessThan(1_000);
      await own;
    }
  });

  it('runs the batch of a server that has gone away', async () => {
    @Resolver()
    class ShortResolver {
      @BatchQuery(() => [String], () => ModeArgs, { maxWaitMs: 300 })
      short(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key, args }) => ({ key, data: [args.mode] }));
      }
    }
    const prefix = newPrefix();
    const first = await startApp([ShortResolver], { prefix });
    const second = await startApp([ShortResolver], { prefix });
    const lost = first.ask('{ short(mode: "a") }').catch(String);
    await sleep(50);
    const answer = second.ask('{ short(mode: "b") }');
    await sleep(50);
    first.app.getHttpServer().closeAllConnections();
    await first.app.close();
    expect(await answer).toEqual(['b']);
    await lost;
  });

  it('finishes a batch with requests of others before it stops', async () => {
    let runs = 0;
    @Resolver()
    class PayResolver {
      @BatchMutation(() => String, () => ModeArgs, {
        maxBatchWeight: 2,
        maxWaitMs: 1_000,
      })
      async pay(requests: BatchRequest<ModeArgs>[]) {
        runs += requests.length;
        await sleep(300);
        return requests.map(({ key }) => ({ key, data: 'paid' }));
      }
    }
    const prefix = newPrefix();
    const first = await startApp([PayResolver], { prefix });
    const second = await startApp([PayResolver], { prefix });
    const waiting = first.ask('mutation { pay(mode: "a") }');
    await sleep(100);
    // Fills the batch, so the second server runs it.
    const own = second.ask('mutation { pay(mode: "b") }').catch(String);
    await sleep(100);
    second.app.getHttpServer().closeAllConnections();
    await second.app.close();
    expect(await waiting).toBe('paid');
    expect(runs).toBe(2);
    await own;
  });

  it('runs a batch that it was just taking when it stops', async () => {
    @Resolver()
    class TakenResolver {
      @BatchQuery(() => [String], () => ModeArgs, { maxWaitMs: 100 })
      taken(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key, args }) => ({ key, data: [args.mode] }));
      }
    }
    const prefix = newPrefix();
    const first = await startApp([TakenResolver], { prefix });
    const second = await startApp([TakenResolver], { prefix });
    // Redis has handed out the batch, but it arrives late.
    const transport = first.app.get(Transport, { strict: false });
    const take = transport.take.bind(transport);
    transport.take = async (...input) => {
      const taken = await take(...input);
      await sleep(300);
      return taken;
    };
    const own = first.ask('{ taken(mode: "a") }').catch(String);
    await sleep(30);
    const answer = second.ask('{ taken(mode: "b") }');
    await sleep(120);
    first.app.getHttpServer().closeAllConnections();
    await first.app.close();
    expect(await answer).toEqual(['b']);
    await own;
  });

  it('answers after the connections were cut', async () => {
    @Resolver()
    class CutResolver {
      @BatchQuery(() => [String], () => ModeArgs, { maxWaitMs: 300 })
      cut(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key }) => ({ key, data: ['ok'] }));
      }
    }
    const prefix = newPrefix();
    const settings = { ...redisOptions, connectionName: prefix };
    const first = await startApp([CutResolver], { prefix, redis: settings });
    const second = await startApp([CutResolver], { prefix, redis: settings });
    const answers = [
      first.ask('{ cut(mode: "a") }'),
      second.ask('{ cut(mode: "b") }'),
    ];
    await sleep(200);
    await cutConnections(prefix);
    expect(await Promise.all(answers)).toEqual([['ok'], ['ok']]);
  });

  // `retryStrategy` is not for a cluster, which connects again at once.
  it.skipIf(redisOptions.cluster)('never runs a request whose client already got an error', async () => {
    const runs: string[] = [];
    @Resolver()
    class LateResolver {
      @BatchMutation(() => String, () => ModeArgs)
      late(requests: BatchRequest<ModeArgs>[]) {
        runs.push(...requests.map(({ args }) => args.mode));
        return requests.map(({ key }) => ({ key, data: 'ok' }));
      }
    }
    const prefix = newPrefix();
    const { ask } = await startApp([LateResolver], {
      prefix,
      timeoutMs: 300,
      redis: {
        ...redisOptions,
        connectionName: prefix,
        // Stays away for longer than the timeout.
        retryStrategy: () => 1_000,
      },
    });
    await cutConnections(prefix);
    await sleep(50);
    expect(await ask('mutation { late(mode: "a") }')).toContain('no batch result after');
    await sleep(1_500);
    expect(await ask('mutation { late(mode: "b") }')).toBe('ok');
    expect(runs).toEqual(['b']);
  });

  it('waits for a Redis that starts after it', async () => {
    @Resolver()
    class EarlyResolver {
      @BatchQuery(() => [String], () => ModeArgs)
      early(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key }) => ({ key, data: ['ok'] }));
      }
    }
    const { hostname, port } = new URL(redisUrl);
    const lateRedis = createServer((client) => {
      const server = connect(Number(port), hostname);
      client.pipe(server).pipe(client);
      client.on('error', () => server.destroy());
      server.on('error', () => client.destroy());
    });
    const listen = (on: number) => new Promise<void>((resolve) => lateRedis.listen(on, '127.0.0.1', resolve));
    await listen(0);
    const { port: latePort } = lateRedis.address() as AddressInfo;
    await new Promise((resolve) => lateRedis.close(resolve));

    const url = new URL(redisUrl);
    url.host = `127.0.0.1:${latePort}`;
    const starting = startApp([EarlyResolver], {
      redis: { ...redisOptions, url: url.href },
    });
    await sleep(500);
    await listen(latePort);
    const { ask } = await starting;
    expect(await ask('{ early(mode: "a") }')).toEqual(['ok']);
    lateRedis.close();
  });

  it('does not wait long for a slow cache', async () => {
    @Resolver()
    class CachedResolver {
      @BatchQuery(() => [String], () => ModeArgs, { cacheTtlMs: 1_000 })
      cached(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key }) => ({ key, data: ['ok'] }));
      }
    }
    const { app, ask } = await startApp([CachedResolver]);
    const { commands } = app.get(RedisConnections, { strict: false });
    commands.get = () => new Promise(() => {});
    expect(await ask('{ cached(mode: "a") }')).toEqual(['ok']);
  });

  it('is not disturbed by settings that change the numbers', async () => {
    @Resolver()
    class NumbersResolver {
      @BatchMutation(() => String, () => ModeArgs)
      numbers(requests: BatchRequest<ModeArgs>[]) {
        return requests.map(({ key }) => ({ key, data: 'ok' }));
      }
    }
    const { ask } = await startApp([NumbersResolver], {
      redis: { ...redisOptions, ...{ stringNumbers: true } },
    });
    expect(await ask('mutation { numbers(mode: "a") }')).toBe('ok');
  });
});

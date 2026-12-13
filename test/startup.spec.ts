import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Injectable, Module, Scope } from '@nestjs/common';
import {
  Field,
  GraphQLModule,
  Int,
  ObjectType,
  Query,
  Resolver,
} from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  BatchModule,
  BatchQuery,
  type BatchRequest,
  Relation,
} from '../src/index.js';
import {
  IdsArgs,
  newPrefix,
  redisOptions,
  startApp,
} from './support/start-app.js';

describe('starting an app', () => {
  it.each([
    [{ redis: undefined }, '`redis` is missing'],
    [{ redis: { url: '' } }, '`redis.url` must look like'],
    [{ redis: { url: undefined } }, '`redis.url` must look like'],
    [{ redis: { url: 'localhost' } }, '`redis.url` must look like'],
    [{ timeoutMs: 0.5 }, 'timeoutMs must be a whole number'],
    [{ timeoutMs: Infinity }, 'timeoutMs must be a whole number'],
    [{ timeoutMs: 2 ** 31 }, 'timeoutMs must be a whole number'],
    [{ errorTtlMs: -1 }, 'errorTtlMs must be a whole number'],
  ])('refuses the options %o', async (options, message) => {
    await expect(startApp([], options as object)).rejects.toThrow(message);
  });

  it('refuses two classes with the same name', async () => {
    const createResolver = (query: string) => {
      @Resolver()
      class ItemsResolver {
        @BatchQuery(() => Int, () => IdsArgs, { name: query })
        items(requests: BatchRequest<IdsArgs>[]) {
          return requests.map(({ key }) => ({ key, data: [] }));
        }
      }
      return ItemsResolver;
    };
    await expect(
      startApp([createResolver('a'), createResolver('b')]),
    ).rejects.toThrow('ItemsResolver.items exists twice');
  });

  it('refuses a resolver that uses something request-scoped', async () => {
    @Injectable({ scope: Scope.REQUEST })
    class Tenant {}

    @Resolver()
    class TenantResolver {
      constructor(readonly tenant: Tenant) {}

      @BatchQuery(() => Int, () => IdsArgs)
      items(requests: BatchRequest<IdsArgs>[]) {
        return requests.map(({ key }) => ({ key, data: [] }));
      }
    }
    Reflect.defineMetadata('design:paramtypes', [Tenant], TenantResolver);
    await expect(startApp([Tenant, TenantResolver])).rejects.toThrow(
      "TenantResolver.items: a class with batch methods can't be request-scoped",
    );
  });

  it('keeps classes apart that inherit the same method', async () => {
    const createBase = (entity: string) => {
      @Resolver({ isAbstract: true })
      abstract class BaseResolver {
        @BatchQuery(() => String, () => IdsArgs, {
          name: `find${entity}`,
          key: ({ ids }) => ids.join(),
          ttlMs: 5_000,
        })
        findAll(requests: BatchRequest<IdsArgs>[]) {
          return requests.map(({ key }) => ({ key, data: [entity] }));
        }
      }
      return BaseResolver;
    };
    @Resolver()
    class CatsResolver extends createBase('Cat') {}
    @Resolver()
    class DogsResolver extends createBase('Dog') {}

    const { ask } = await startApp([CatsResolver, DogsResolver]);
    for (let run = 0; run < 2; run++) {
      const answers = await Promise.all([
        ask('{ findCat(ids: [1]) }'),
        ask('{ findDog(ids: [1]) }'),
      ]);
      expect(answers).toEqual([['Cat'], ['Dog']]);
    }
  });

  it('takes options from a factory, and relations loaded after it', async () => {
    @Injectable()
    class Config {
      readonly redis = redisOptions;
    }
    @Module({ providers: [Config], exports: [Config] })
    class ConfigModule {}

    const batchModule = BatchModule.forRootAsync({
      imports: [ConfigModule],
      inject: [Config],
      useFactory: async (config: Config) => ({
        redis: config.redis,
        prefix: newPrefix(),
      }),
    });

    @Resolver()
    class PetsResolver {
      @BatchQuery(() => String, () => IdsArgs)
      pets(requests: BatchRequest<IdsArgs>[]) {
        return requests.map(({ key, args }) => ({
          key,
          data: [`pet of ${args.ids}`],
        }));
      }
    }
    @ObjectType()
    class LateOwner {
      @Field(() => Int)
      id: number;

      @Relation(() => PetsResolver, 'ids', 'id', 'pets')
      pets: string[];
    }
    @Resolver()
    class OwnerResolver {
      @Query(() => LateOwner)
      owner() {
        return { id: 7 };
      }
    }

    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphQLModule.forRoot<ApolloDriverConfig>({
          driver: ApolloDriver,
          autoSchemaFile: true,
        }),
        batchModule,
      ],
      providers: [PetsResolver, OwnerResolver],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0);
    const { body } = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query: '{ owner { pets } }' });
    await app.close();
    expect(body).toEqual({ data: { owner: { pets: ['pet of 7'] } } });
  });
});

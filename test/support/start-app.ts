import { randomUUID } from 'node:crypto';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import type { INestApplication, Provider } from '@nestjs/common';
import { ArgsType, Field, GraphQLModule, Int, Query, Resolver } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach } from 'vitest';
import { BatchModule, type BatchModuleOptions, type BatchRedisOptions } from '../../src/index.js';

export const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

/** Set REDIS_CLUSTER=true when REDIS_URL is a node of a cluster. */
export const redisOptions: BatchRedisOptions = {
  url: redisUrl,
  cluster: process.env.REDIS_CLUSTER === 'true',
};

/** With MEMORY=true, the tests run without Redis. Those with several servers can't. */
export const isMemory = process.env.MEMORY === 'true';

/** What the tests use, if they don't need Redis itself. */
export const storage: BatchModuleOptions['redis'] = isMemory ? false : redisOptions;

/** A start of the Redis keys that no other test has. */
export const newPrefix = (): string => `test-${randomUUID()}`;

@ArgsType()
export class ModeArgs {
  @Field()
  mode: string;
}

@ArgsType()
export class IdsArgs {
  @Field(() => [Int])
  ids: number[];
}

/** A schema needs a query. */
@Resolver()
class PingResolver {
  @Query(() => String)
  ping() {
    return 'pong';
  }
}

const apps: INestApplication[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

/** Starts a server with these resolvers. It is closed after the test. */
export async function startApp(providers: Provider[], options: Partial<BatchModuleOptions> = {}, graphql: Partial<ApolloDriverConfig> = {}) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      GraphQLModule.forRoot<ApolloDriverConfig>({
        driver: ApolloDriver,
        autoSchemaFile: true,
        ...graphql,
      }),
      BatchModule.forRoot({
        redis: storage,
        prefix: newPrefix(),
        timeoutMs: 2_000,
        user: ({ req }) => JSON.parse(req.headers['x-user'] ?? 'null'),
        ...options,
      }),
    ],
    providers: [PingResolver, ...providers],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0);
  apps.push(app);

  /** Returns the data of the only field in the query, or the error message. */
  const ask = async (query: string, user?: object): Promise<unknown> => {
    const post = request(app.getHttpServer()).post('/graphql');
    if (user) post.set('x-user', JSON.stringify(user));
    const { body } = await post.send({ query });
    return body.errors?.[0].message ?? Object.values(body.data)[0];
  };
  return { app, ask };
}

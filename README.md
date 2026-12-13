<div align="center">

<a href="https://generalsimus.github.io/nestjs-scaleql/">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Generalsimus/nestjs-scaleql/main/.github/assets/banner-dark.png">
  <img src="https://raw.githubusercontent.com/Generalsimus/nestjs-scaleql/main/.github/assets/banner-light.png" width="800" alt="Requests from three servers meet in Redis and go to your method as one batch">
</picture>
</a>

# nestjs-scaleql

Batching, caching and relations for NestJS GraphQL, shared across all your servers with Redis

[![npm version](https://img.shields.io/npm/v/nestjs-scaleql)](https://www.npmjs.com/package/nestjs-scaleql)
[![docs](https://img.shields.io/badge/docs-online-1667d9)](https://generalsimus.github.io/nestjs-scaleql/)
[![tests](https://img.shields.io/github/actions/workflow/status/Generalsimus/nestjs-scaleql/publish.yml?branch=main&label=tests)](https://github.com/Generalsimus/nestjs-scaleql/actions/workflows/publish.yml)
[![license](https://img.shields.io/npm/l/nestjs-scaleql)](https://github.com/Generalsimus/nestjs-scaleql/blob/main/LICENSE)

**[Documentation](https://generalsimus.github.io/nestjs-scaleql/)** · [Install](#install) · [Quick start](#quick-start) · [Caching](#caching) · [Users](#users-and-private-data) · [Mutations](#mutations) · [Relations](#relations) · [API](#api)

</div>

When 100 people open the same page, a normal resolver runs 100 times. With this package, the requests wait in Redis for a few milliseconds, and then your method runs **once** for all of them, even if they arrived at different servers.

```
Without:  100 requests  →  100 resolver calls  →  100 database queries
With:     100 requests  →    1 resolver call   →    1 database query
```

## Features

- **[Batching](#quick-start)** of queries and mutations from all users and servers
- **Merging** of identical queries, so they run only once
- **[Caching](#caching)** of whole answers, single items and errors
- **[Relations](#relations)** such as `author.books`, without the N+1 problem
- **[Private data stays private](#users-and-private-data):** users never share data unless you allow it
- **[Type-safe](#relations):** TypeScript checks the arguments of your methods and the names in relations

## When to use it

[DataLoader](https://github.com/graphql/dataloader) groups the loads of one request. This package groups the requests of all users, on all servers:

|                          | DataLoader            | nestjs-scaleql            |
| ------------------------ | --------------------- | ------------------------- |
| Groups the loads of      | normally one request  | all users and servers     |
| Keeps results            | in memory, per loader | in Redis, for all servers |
| Needs Redis              | no                    | yes                       |
| Extra wait for a request | almost none           | 20 ms by default          |

It fits apps with several servers where many people read the same data. For one server with little traffic, DataLoader is the simpler choice.

## Install

```sh
npm install nestjs-scaleql
```

You need:

- NestJS 12 with [GraphQL set up](https://docs.nestjs.com/graphql/quick-start) (`@nestjs/graphql` 14)
- Node.js 20 or newer
- Redis 5 or newer, or Valkey. A cluster works too.

The package is an ES module and has its own TypeScript types.

## Quick start

**1. Add the module** to your root module:

```ts
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { BatchModule } from 'nestjs-scaleql';
import { BooksResolver } from './books.resolver.js';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
    }),
    BatchModule.forRoot({
      redis: { url: 'redis://localhost:6379' },
      user: () => null, // No login yet, so everything is public.
    }),
  ],
  providers: [BooksResolver],
})
export class AppModule {}
```

**2. Write the query.** `@BatchQuery()` replaces `@Query()` and `@Args()`. Your method gets a list of requests and returns one answer for each:

```ts
import { ArgsType, Field, Int, ObjectType, Resolver } from '@nestjs/graphql';
import { BatchQuery, type BatchRequest } from 'nestjs-scaleql';

@ObjectType()
export class Book {
  @Field(() => Int)
  id: number;

  @Field()
  title: string;
}

@ArgsType()
export class BooksArgs {
  @Field(() => [Int])
  ids: number[];
}

// Stands for your database.
const findBooks = async (ids: number[]): Promise<Book[]> =>
  ids.map((id) => ({ id, title: `Book ${id}` }));

@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => Book, () => BooksArgs)
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // One database call for the whole batch.
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await findBooks([...ids]);

    // One answer for each request. Copy its key.
    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.ids.includes(book.id)),
    }));
  }
}
```

**3. Ask for books.** For clients, it is a normal GraphQL query:

```graphql
{
  getBooks(ids: [1, 2]) {
    title
  }
}
```

To fail only one request, return `{ key, error: new NotFoundException() }` for it. If the method throws, the whole batch fails.

→ [Quick start in the docs](https://generalsimus.github.io/nestjs-scaleql/guide/quick-start)

## Caching

Nothing is cached until you ask for it. A query can use one of two ways.

**Whole answers**, for searches and filters:

```ts
@BatchQuery(() => Book, () => BooksArgs, { ttlMs: 10_000 })
```

**Every item on its own**, for loading by ids. Your method then only gets the ids that are missing:

```ts
export const bookKey = (id: number) => `book:${id}`;

@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => Book, () => BooksArgs, {
    itemCache: {
      listArg: 'ids', // Split this argument.
      matchBy: (book) => book.id, // Which id a returned book belongs to.
      key: bookKey,
      ttlMs: 60_000,
    },
  })
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // The same as above.
  }
}
```

After a change, clear the old data with the same key function. This works anywhere in your app and counts for all servers:

```ts
await clearCache(bookKey, 1);
await clearCacheMany(bookKey, [[1], [2], [3]]);
```

→ [Caching guide](https://generalsimus.github.io/nestjs-scaleql/guide/caching)

## Users and private data

Tell the package who sent a request. Your guard has already set `req.user`:

```ts
BatchModule.forRoot({
  redis: { url: 'redis://localhost:6379' },
  user: ({ req }) => req.user, // An object with an `id`, or nothing for a guest.
});
```

Every request in a batch then has its own `user`, and two users never share an answer. With a `key` you decide who does:

| `key`                                                                | Who shares an answer            |
| -------------------------------------------------------------------- | ------------------------------- |
| none                                                                 | nobody, each user has their own |
| `({ ids }) => ids.join()`                                            | everyone                        |
| `({ ids }, user: User \| null) => JSON.stringify([user?.role, ids])` | everyone with the same role     |

> **Careful:** a key without the user makes the answer public. Put everything in it that changes the result.

If you forget the user in a key, your method gets `user: null`. It then finds no data, instead of giving one user the data of another.

→ [Users guide](https://generalsimus.github.io/nestjs-scaleql/guide/users)

## Mutations

`@BatchMutation()` works the same, with one value for each request. Every mutation runs, also two identical ones:

```ts
@BatchMutation(() => Order, () => CreateOrderArgs)
async createOrder(requests: BatchRequest<CreateOrderArgs, User>[]) {
  const orders = requests.map(({ args, user }) => ({
    id: randomUUID(),
    product: args.product,
    userId: user?.id,
  }));
  await saveOrders(orders); // One insert for the whole batch.
  return requests.map(({ key }, index) => ({ key, data: orders[index] }));
}
```

With a `key`, mutations of one user with the same key run once in a batch, for example after a double click.

→ [Mutations guide](https://generalsimus.github.io/nestjs-scaleql/guide/mutations)

## Relations

`@Relation()` adds a field to a model and fills it with a batch query. For 50 authors, `getAuthorBooks` runs once:

```ts
@ObjectType()
export class Author {
  @Field(() => Int)
  id: number;

  // Calls getAuthorBooks of BooksResolver with authorIds = [id].
  @Relation(() => BooksResolver, 'authorIds', 'id', 'getAuthorBooks')
  books?: Book[];
}
```

TypeScript checks the names. Guards of the query don't run for a relation, so don't connect a public model to a protected query.

→ [Relations guide](https://generalsimus.github.io/nestjs-scaleql/guide/relations)

## API

All times are in milliseconds. The [reference](https://generalsimus.github.io/nestjs-scaleql/reference/module) explains every option with examples.

### `BatchModule.forRoot(options)`

Global, so import it once. `forRootAsync({ imports, inject, useFactory })` takes the same options from a function.

| Option       | Default            | Description                                                                                                                   |
| ------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `redis`      | required           | `{ url }` or any [ioredis option](https://redis.github.io/ioredis/index.html#RedisOptions). Add `cluster: true` for a cluster |
| `user`       | no users           | `(graphqlContext) => user`. Runs after your guards                                                                            |
| `prefix`     | `'nestjs-scaleql'` | Start of every Redis key. Apps that share a Redis need different ones                                                         |
| `timeoutMs`  | `30000`            | How long a request waits for its result                                                                                       |
| `errorTtlMs` | `0`                | How long to keep errors that a query with `ttlMs` returns. A number or `(error) => number`                                    |

### `@BatchQuery(itemType, argsType, options?)`

Returns a list of `itemType`. Takes all options of `@Query()` too.

| Option           | Default                  | Description                                                             |
| ---------------- | ------------------------ | ----------------------------------------------------------------------- |
| `maxWaitMs`      | `20`                     | Longest wait for a batch to fill                                        |
| `maxBatchWeight` | `100`                    | A batch with this many requests runs at once                            |
| `weight`         | `1` for each request     | `(args) => number`. How much a request counts, for example `ids.length` |
| `key`            | hash of args and user    | `(args, user) => string`. Requests with the same key share one answer   |
| `findOne`        | none                     | Name of a second query that returns the first item, or `null`           |
| `ttlMs`          | `0`                      | How long to cache the whole answer. A number or `(args, key) => number` |
| `errorTtlMs`     | the one of `BatchModule` | How long to cache a returned error. Thrown errors are never cached      |
| `itemCache`      | none                     | `{ listArg, matchBy, key?, ttlMs }`. See [Caching](#caching)            |

### `@BatchMutation(returnType, argsType, options?)`

Takes `maxWaitMs`, `maxBatchWeight`, `weight` and `key` from above, and all options of `@Mutation()`. Without a `key`, every mutation runs.

### `@Relation(resolver, listArg, parentField, query, options?)`

| Option     | Default       | Description                        |
| ---------- | ------------- | ---------------------------------- |
| `one`      | `false`       | The first item instead of the list |
| `nullable` | same as `one` | Whether the field can be `null`    |

### `clearCache(key, ...parameters)` and `clearCacheMany(key, list)`

Remove cached answers or items. `key` is the function that the query has, and the parameters are what it takes.

### Types

`BatchRequest<Args, User>` is `{ key, args, user }`. `BatchResponse<Data>` is `{ key, data }` or `{ key, error }`.

## Good to know

- **Redis is required.** Batched queries and mutations fail while it is down, and work again when it is back.
- **If a server crashes** while it runs a batch, those clients get an error after `timeoutMs`. Nothing runs a second time.
- **After a timeout, a mutation may still have run.** Check before you send it again.
- **Call `app.enableShutdownHooks()`**, so a server that is stopped finishes its batches first.
- **Use the Redis setting `noeviction`**, or leave enough memory. A full Redis can throw away waiting requests.

More help is in the docs: [going to production](https://generalsimus.github.io/nestjs-scaleql/guide/production) and [troubleshooting](https://generalsimus.github.io/nestjs-scaleql/guide/troubleshooting).

## Contributing

Questions and bugs are welcome in the [issues](https://github.com/Generalsimus/nestjs-scaleql/issues), and so are pull requests. Please report security problems [in private](https://github.com/Generalsimus/nestjs-scaleql/security/advisories/new).

```sh
npm ci
npm test   # needs Redis on localhost:6379, or REDIS_URL

./test/support/start-cluster.sh   # needs Docker
npm run test:cluster
```

## License

[MIT](https://github.com/Generalsimus/nestjs-scaleql/blob/main/LICENSE)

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

When 100 people open the same page, a normal resolver runs 100 times. With this package, the requests wait in Redis for a few milliseconds. Then your method runs **once** for all of them, even if they arrived at different servers.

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
- **[Tracing](https://generalsimus.github.io/nestjs-scaleql/guide/tracing)** with OpenTelemetry, also when another server ran the batch
- **[Type-safe](#relations):** TypeScript checks the arguments of your methods and the names in relations

## When to use it

Use it when you have several servers and many people read the same data. For one server with little traffic, [DataLoader](https://github.com/graphql/dataloader) is the simpler choice:

|                          | DataLoader            | nestjs-scaleql            |
| ------------------------ | --------------------- | ------------------------- |
| Groups the loads of      | normally one request  | all users and servers     |
| Keeps results            | in memory, per loader | in Redis, for all servers |
| Needs Redis              | no                    | for more than one server  |
| Extra wait for a request | almost none           | 20 ms by default          |

## Install

```sh
npm install nestjs-scaleql
```

You need:

- NestJS 12 with [GraphQL set up](https://docs.nestjs.com/graphql/quick-start) (`@nestjs/graphql` 14)
- Node.js 20 or newer
- Redis 5 or newer, or Valkey. A cluster works too. An app on one server can [run without Redis](https://generalsimus.github.io/nestjs-scaleql/guide/memory).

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

// Replace this with your database.
const findBooks = async (ids: number[]): Promise<Book[]> =>
  ids.map((id) => ({ id, title: `Book ${id}` }));

@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => [Book], () => BooksArgs)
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

For a single element instead of a list, write `() => Book` and return one book as `data`.

**3. Ask for books.** For clients, it is a normal GraphQL query:

```graphql
{
  getBooks(ids: [1, 2]) {
    title
  }
}
```

When three clients ask at the same time, your method runs once. Identical requests are merged, so it gets only two (shown here without their `key` and `user`):

```
Client A:  getBooks(ids: [1])  ┐
Client B:  getBooks(ids: [1])  ├→  getBooks([{ args: { ids: [1] } }, { args: { ids: [2] } }])
Client C:  getBooks(ids: [2])  ┘
```

**Errors:** to fail only one request, return `{ key, error: new NotFoundException('No such book') }` for it. If the method throws, all requests of the batch fail.

→ [Quick start in the docs](https://generalsimus.github.io/nestjs-scaleql/guide/quick-start)

## Caching

Nothing is cached until you ask for it. A query can use one of two ways.

**Cache whole answers**, for searches and filters. Add one option to the query:

```ts
@BatchQuery(() => [Book], () => BooksArgs, { cacheTtlMs: 10_000 }) // 10 seconds
```

**Cache every item on its own**, for loading by ids. If book 1 is cached and a client asks for books 1 and 2, your method only gets `ids: [2]`:

```ts
export const bookKey = (id: number) => `book:${id}`;

@BatchQuery(() => [Book], () => BooksArgs, {
  itemCache: {
    listArg: 'ids', // The argument with the list of ids.
    matchBy: (book) => book.id, // The id that a returned book belongs to.
    key: bookKey, // The name of a book in the cache.
    ttlMs: 60_000, // 1 minute
  },
})
```

The method itself stays the same.

**Clear the cache after a change**, so clients see the new data at once. Pass the same key function and the id. It works anywhere in your app and for all servers:

```ts
@Mutation(() => Book)
async renameBook(
  @Args('id', { type: () => Int }) id: number,
  @Args('title') title: string,
) {
  const book = await saveTitle(id, title); // Your database update.
  await clearCache(bookKey, id);
  return book;
}
```

→ [Caching guide](https://generalsimus.github.io/nestjs-scaleql/guide/caching)

## Users and private data

If your app has a login, tell the package who sent a request. This example uses the `req.user` that your auth guard sets:

```ts
BatchModule.forRoot({
  redis: { url: 'redis://localhost:6379' },
  user: ({ req }) => req.user, // An object with an `id`, or nothing for a guest.
});
```

Now two users never share an answer, and your method finds the sender in `request.user`.

Some data is the same for everyone, such as a list of books. Then let users share it with a `key`. Requests with the same key get the same answer:

```ts
@BatchQuery(() => [Book], () => BooksArgs, { key: ({ ids }) => ids.join() })
```

| `key`                                                                | Who shares an answer            |
| -------------------------------------------------------------------- | ------------------------------- |
| none                                                                 | nobody, each user has their own |
| `({ ids }) => ids.join()`                                            | everyone                        |
| `({ ids }, user: User \| null) => JSON.stringify([user?.role, ids])` | everyone with the same role     |

`User` is your own type of the object that `user` returns.

> **Careful:** a key without the user makes the answer public. This is also true for the `key` of `itemCache`, such as `bookKey` above. Put everything in the key that changes the result.

If you forget the user in a key, your method gets `user: null`. So it can't give one user the private data of another.

→ [Users guide](https://generalsimus.github.io/nestjs-scaleql/guide/users)

## Mutations

`@BatchMutation()` works the same way, but each request gets one value instead of a list. Here, many orders become one insert:

```ts
@ArgsType()
export class CreateOrderArgs {
  @Field()
  product: string;
}

@ObjectType()
export class Order {
  @Field(() => ID)
  id: string;

  @Field()
  product: string;
}

@Resolver(() => Order)
export class OrdersResolver {
  @BatchMutation(() => Order, () => CreateOrderArgs)
  async createOrder(requests: BatchRequest<CreateOrderArgs>[]) {
    const orders = requests.map(({ args, user }) => ({
      id: randomUUID(),
      product: args.product,
      userId: user?.id,
    }));
    await insertOrders(orders); // One insert for the whole batch.

    return requests.map(({ key }, index) => ({ key, data: orders[index] }));
  }
}
```

Every mutation runs, even if two are identical. To run a double click only once, add a `key`: mutations of one user with the same key run once in a batch.

→ [Mutations guide](https://generalsimus.github.io/nestjs-scaleql/guide/mutations)

## Relations

`@Relation()` adds a field to a model and fills it with a batch query. For example, `author.books` needs a query that finds books by a list of authors:

```ts
@ArgsType()
export class AuthorBooksArgs {
  @Field(() => [Int])
  authorIds: number[];
}

@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => [Book], () => AuthorBooksArgs)
  async getAuthorBooks(requests: BatchRequest<AuthorBooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.authorIds));
    const books = await findBooksByAuthors([...ids]); // One database call.

    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.authorIds.includes(book.authorId)),
    }));
  }
}
```

Then add the field to the author:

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

When a client loads 50 authors with their books, `getAuthorBooks` runs once, not 50 times. TypeScript reports a misspelled name.

Clients can give the field the other arguments of the query. If `getAuthorBooks` has a `limit`, then `books(limit: 3)` works too. Models that extend `Author` also have `books`.

> **Careful:** `@UseGuards()` of the query runs for its relations too, but by default NestJS runs no global guards for them. If the books are private, [protect the relation](https://generalsimus.github.io/nestjs-scaleql/guide/relations#protect-a-relation).

→ [Relations guide](https://generalsimus.github.io/nestjs-scaleql/guide/relations)

## API

All times are in milliseconds. The [reference](https://generalsimus.github.io/nestjs-scaleql/reference/module) explains every option with examples.

### `BatchModule.forRoot(options)`

Global, so import it once. `forRootAsync({ imports, inject, useFactory })` takes the same options from a function.

| Option       | Default            | Description                                                                                                                   |
| ------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `redis`      | required           | `{ url }` or any [ioredis option](https://redis.github.io/ioredis/index.html#RedisOptions). Add `cluster: true` for a cluster. `false` uses the memory of one server |
| `user`       | no users           | `(graphqlContext) => user`. Runs after your guards                                                                            |
| `prefix`     | `'nestjs-scaleql'` | Start of every Redis key. Apps that share a Redis need different ones                                                         |
| `fallback`   | `false`            | With `true`, each server continues in memory while Redis is down                                                              |
| `timeoutMs`  | `30000`            | How long a request waits for its result                                                                                       |
| `errorTtlMs` | `0`                | How long to keep errors that a query with `cacheTtlMs` returns. A number or `(error) => number`                               |

### `@BatchQuery(returnType, argsType, options?)`

`() => [Book]` returns a list, and `() => Book` a single book. `findOne` and `itemCache` need a list. Takes all options of `@Query()` too.

| Option           | Default                  | Description                                                                            |
| ---------------- | ------------------------ | -------------------------------------------------------------------------------------- |
| `maxWaitMs`      | `20`                     | Longest wait for a batch to fill                                                       |
| `maxBatchWeight` | `100`                    | A batch with this many requests runs at once                                           |
| `weight`         | `1` for each request     | `(args) => number`. How much a request counts, for example `ids.length`                |
| `key`            | hash of args and user    | `(args, user) => string`. Requests with the same key share one answer                  |
| `findOne`        | none                     | Adds a query with this name, such as `'getBook'`. It returns the first item, or `null` |
| `cacheTtlMs`     | `0`                      | How long to cache the whole answer. A number or `(args, key) => number`                |
| `errorTtlMs`     | the one of `BatchModule` | How long to cache a returned error. Thrown errors are never cached                     |
| `itemCache`      | none                     | `{ listArg, matchBy, key?, ttlMs }`. See [Caching](#caching)                           |

### `@BatchMutation(returnType, argsType, options?)`

Takes `maxWaitMs`, `maxBatchWeight`, `weight` and `key` from above, and all options of `@Mutation()`. Without a `key`, every mutation runs.

### `@Relation(resolver, arg, parentField, query, options?)`

| Option     | Default       | Description                        |
| ---------- | ------------- | ---------------------------------- |
| `one`      | `false`       | The first item instead of the list |
| `nullable` | same as `one` | Whether the field can be `null`    |

### `clearCache(key, ...parameters)` and `clearCacheMany(key, list)`

Remove cached answers or items. `key` is the same function that the query uses, and the parameters are what it takes:

```ts
await clearCache(bookKey, 1);
await clearCacheMany(bookKey, [[1], [2], [3]]);
```

### Types

`BatchRequest<Args, User>` is `{ key, args, user }`. `BatchResponse<Data>` is `{ key, data }` or `{ key, error }`.

## Good to know

- **Redis has to be up.** While it is down, batched queries and mutations wait for it, and fail after `timeoutMs` (30 seconds by default). With `fallback: true`, each server runs them in its own memory instead. With `redis: false` there is no Redis, but servers then share nothing.
- **If a server crashes** while it runs a batch, those clients get an error after `timeoutMs`. Nothing runs a second time.
- **After a timeout, a mutation may still have run.** Check before you send it again.
- **Call `app.enableShutdownHooks()`**, so a server that is stopped finishes its batches first.
- **Give Redis enough memory.** When it is full, requests fail or get lost. See [Scaling](https://generalsimus.github.io/nestjs-scaleql/guide/scaling).

More help is in the docs: [going to production](https://generalsimus.github.io/nestjs-scaleql/guide/production) and [troubleshooting](https://generalsimus.github.io/nestjs-scaleql/guide/troubleshooting).

## Contributing

Questions and bugs are welcome in the [issues](https://github.com/Generalsimus/nestjs-scaleql/issues), and so are pull requests. Please report security problems [in private](https://github.com/Generalsimus/nestjs-scaleql/security/advisories/new).

```sh
npm ci
npm test              # needs Redis on localhost:6379, or REDIS_URL
npm run test:memory   # needs no Redis

./test/support/start-cluster.sh   # needs Docker
npm run test:cluster
```

## License

[MIT](https://github.com/Generalsimus/nestjs-scaleql/blob/main/LICENSE)

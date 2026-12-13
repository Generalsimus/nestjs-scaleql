# nestjs-scaleql

Batching and caching for NestJS GraphQL, shared by **all your servers** through Redis.

When 100 clients ask for a book at the same moment, your database normally gets 100 queries. With this package your method runs **once** and receives all the requests as a list, even if they arrived at different servers.

- **Batches** the requests of all servers, for queries and mutations
- **Merges** identical queries, so they run only once
- **Caches** whole answers, single items and errors in Redis
- **Keeps users apart**: private data is never shared by accident
- **Fills relations** such as `author.books` without the N+1 problem

## Install

You need NestJS 12 with `@nestjs/graphql` 14, Node.js 20 or newer, and Redis 5 or newer (or Valkey).

The package is not on npm yet. Install it from GitHub:

```sh
npm install github:Generalsimus/nestjs-scaleql
```

## Use

Import the module once, in your root module:

```ts
BatchModule.forRoot({
  redis: { url: 'redis://localhost:6379' },
  // Who sent the request. Your guard has already set `req.user`.
  user: ({ req }) => req.user,
});
```

Then replace `@Query()` and `@Args()` with `@BatchQuery()`:

```ts
@Resolver(() => Book)
export class BooksResolver {
  @BatchQuery(() => Book, () => BooksArgs)
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // One database call for the whole batch.
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await this.books.findByIds([...ids]);

    // One answer for each request. Copy its key.
    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.ids.includes(book.id)),
    }));
  }
}
```

Clients use it like any other query:

```graphql
{
  getBooks(ids: [1, 2]) {
    title
  }
}
```

## Cache

```ts
const bookKey = (id: number) => `book:${id}`;

@BatchQuery(() => Book, () => BooksArgs, {
  itemCache: {
    listArg: 'ids',
    matchBy: (book) => book.id,
    key: bookKey,
    ttlMs: 60_000,
  },
})
getBooks(requests: BatchRequest<BooksArgs>[]) {
  // The same as above.
}
```

Each book is cached on its own, and your method only gets the ids that are missing. After a change, clear it on all servers:

```ts
await clearCache(bookKey, 1);
```

## Options

| Where                                        | Options                                              |
| -------------------------------------------- | ---------------------------------------------------- |
| `BatchModule.forRoot()` and `forRootAsync()` | `redis`, `user`, `prefix`, `timeoutMs`, `errorTtlMs` |
| `@BatchQuery()` and `@BatchMutation()`       | `key`, `weight`, `maxWaitMs`, `maxBatchWeight`       |
| `@BatchQuery()` only                         | `findOne`, `ttlMs`, `errorTtlMs`, `itemCache`        |
| `@Relation()`                                | `one`, `nullable`                                    |

Each option is explained in your editor when you hover over it.

## Good to know

- **A key without the user makes the answer public.** Without your own `key`, every user has their own answer.
- **Every mutation runs**, also two identical ones. Give it a `key` if a double click should run it once.
- **Batching adds a short wait**, 20 ms by default (`maxWaitMs`). It helps when many requests arrive at the same time.
- **Redis is required.** Batched queries and mutations fail while it is down.
- **If a server crashes** while it runs a batch, those clients get an error after `timeoutMs`. Nothing runs a second time.
- **Call `app.enableShutdownHooks()`** so a server that is stopped finishes its batches first.
- **Redis Cluster**, such as AWS ElastiCache Serverless: set `redis: { url, cluster: true }`.

## Develop

```sh
npm ci
npm test   # needs Redis on localhost:6379, or REDIS_URL

./test/support/start-cluster.sh   # needs Docker
npm run test:cluster
```

## License

[MIT](LICENSE)

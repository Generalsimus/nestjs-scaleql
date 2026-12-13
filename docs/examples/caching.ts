import { NotFoundException } from '@nestjs/common';
import { Resolver } from '@nestjs/graphql';
import {
  BatchMutation,
  BatchQuery,
  type BatchRequest,
  type BatchResponse,
  clearCacheMany,
} from 'nestjs-scaleql';
import {
  Book,
  BooksArgs,
  CreateOrderArgs,
  db,
  Order,
  OrdersArgs,
  RenameBookArgs,
  TranslatedBooksArgs,
  type User,
} from './shared.js';

/** The insert and the answers of `createOrder` in mutations.ts. */
declare function createOrders(
  requests: BatchRequest<CreateOrderArgs, User>[],
): Promise<BatchResponse<Order>[]>;

// #region response
export const myOrdersKey = ({ product }: OrdersArgs, user: User | null) =>
  JSON.stringify([user?.id, product]);

@Resolver(() => Order)
export class OrdersResolver {
  @BatchQuery(() => Order, () => OrdersArgs, {
    key: myOrdersKey,
    ttlMs: 10_000,
  })
  getMyOrders(requests: BatchRequest<OrdersArgs, User>[]) {
    // ...
    // #endregion response
    return requests.map(({ key }) => ({ key, data: [] as Order[] }));
  }

  // #region ttl-function
  @BatchQuery(() => Order, () => OrdersArgs, {
    // One product rarely changes. The full list has to be fresh.
    ttlMs: ({ product }) => (product ? 60_000 : 0),
  })
  getOrders(requests: BatchRequest<OrdersArgs>[]) {
    // ...
    // #endregion ttl-function
    return requests.map(({ key }) => ({ key, data: [] as Order[] }));
  }

  // #region clear-request
  @BatchMutation(() => Order, () => CreateOrderArgs)
  async createOrder(requests: BatchRequest<CreateOrderArgs, User>[]) {
    // One insert for the whole batch, as in "Batch mutations".
    const responses = await createOrders(requests);

    // An order is in two cached lists: all products, and this product.
    await clearCacheMany(
      myOrdersKey,
      requests.flatMap(({ args: { product }, user }) => [
        [{}, user],
        [{ product }, user],
      ]),
    );
    return responses;
  }
  // #endregion clear-request
}

@Resolver(() => Book)
export class ErrorsResolver {
  // #region errors
  @BatchQuery(() => Book, () => BooksArgs, {
    ttlMs: 60_000,
    errorTtlMs: (error) => (error instanceof NotFoundException ? 5_000 : 0),
  })
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // ...
    // #endregion errors
    return requests.map(({ key }) => ({
      key,
      error: new NotFoundException('No such books'),
    }));
  }
}

// #region item-key
export const bookKey = (id: number) => `book:${id}`;
// #endregion item-key

// #region other-args
export const translatedBookKey = (
  id: number,
  { language }: { language?: string },
) => `${language ?? 'original'}:${id}`;
// #endregion other-args

@Resolver(() => Book)
export class TranslatedBooksResolver {
  @BatchQuery(() => Book, () => TranslatedBooksArgs, {
    itemCache: {
      listArg: 'ids',
      matchBy: (book) => book.id,
      key: translatedBookKey,
      ttlMs: 60_000,
    },
  })
  getTranslatedBooks(requests: BatchRequest<TranslatedBooksArgs>[]) {
    return requests.map(({ key }) => ({ key, data: [] as Book[] }));
  }
}

export async function clearTranslations(id: number) {
  // #region clear-all
  await clearCacheMany(translatedBookKey, [
    [id, {}],
    [id, { language: 'en' }],
    [id, { language: 'de' }],
  ]);
  // #endregion clear-all
}

@Resolver(() => Book)
export class BooksResolver {
  // #region item
  @BatchQuery(() => Book, () => BooksArgs, {
    itemCache: {
      // Split this argument.
      listArg: 'ids',
      // Which id a returned book belongs to.
      matchBy: (book) => book.id,
      key: bookKey,
      ttlMs: 60_000,
    },
  })
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await db.books.findByIds([...ids]);

    return requests.map(({ key, args }) => ({
      key,
      data: books.filter((book) => args.ids.includes(book.id)),
    }));
  }
  // #endregion item

  // #region clear-item
  @BatchMutation(() => Book, () => RenameBookArgs)
  async renameBook(requests: BatchRequest<RenameBookArgs>[]) {
    // One update for the whole batch.
    const books = await db.books.renameMany(requests.map(({ args }) => args));
    // Remove the old versions from the cache.
    await clearCacheMany(
      bookKey,
      books.map(({ id }) => [id]),
    );

    return requests.map(({ key, args: { id } }) => {
      const data = books.find((book) => book.id === id);
      if (!data) return { key, error: new Error(`No book ${id}`) };
      return { key, data };
    });
  }
  // #endregion clear-item
}

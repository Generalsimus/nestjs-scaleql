import { NotFoundException } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import {
  BatchMutation,
  BatchQuery,
  type BatchRequest,
  type BatchResponse,
  clearCache,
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
  SearchBooksArgs,
  TranslatedBooksArgs,
  type User,
} from './shared.js';

/** The insert and the answers of `createOrder` in mutations.ts. */
declare function createOrders(
  requests: BatchRequest<CreateOrderArgs, User>[],
): Promise<BatchResponse<Order>[]>;

@Resolver(() => Book)
export class SearchResolver {
  // #region response
  @BatchQuery(() => [Book], () => SearchBooksArgs, {
    cacheTtlMs: 10_000, // 10 seconds
  })
  searchBooks(requests: BatchRequest<SearchBooksArgs>[]) {
    // The method is the same as without a cache.
    // #hide
    return [];
    // #show
  }
  // #endregion response
}

@Resolver(() => Book)
export class SearchTimeResolver {
  // #region ttl-function
  @BatchQuery(() => [Book], () => SearchBooksArgs, {
    // Without a text, it lists the newest books. Keep those fresh.
    cacheTtlMs: ({ text }) => (text ? 60_000 : 0),
  })
  searchBooks(requests: BatchRequest<SearchBooksArgs>[]) {
    // The method is the same as without a cache.
    // #hide
    return [];
    // #show
  }
  // #endregion ttl-function
}

// #region request-key
export const myOrdersKey = ({ product }: OrdersArgs, user: User | null) =>
  JSON.stringify([user?.id, product]);

@Resolver(() => Order)
export class OrdersResolver {
  @BatchQuery(() => [Order], () => OrdersArgs, {
    key: myOrdersKey,
    cacheTtlMs: 10_000,
  })
  getMyOrders(requests: BatchRequest<OrdersArgs, User>[]) {
    // Load the orders of all users in the batch.
    // #hide
    return [];
    // #show
  }
}
// #endregion request-key

@Resolver(() => Order)
export class CreateOrderResolver {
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
  @BatchQuery(() => [Book], () => BooksArgs, {
    cacheTtlMs: 60_000,
    errorTtlMs: (error) => (error instanceof NotFoundException ? 5_000 : 0),
  })
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // Return { key, error } for books that don't exist.
    // #hide
    return [];
    // #show
  }
  // #endregion errors
}

// #region item-key
// Book 1 is in the cache as "book:1".
export const bookKey = (id: number) => `book:${id}`;
// #endregion item-key

// #region other-args
export const translatedBookKey = (id: number, args: { language?: string }) =>
  `${args.language ?? 'original'}:${id}`;
// #endregion other-args

@Resolver(() => Book)
export class TranslatedBooksResolver {
  @BatchQuery(() => [Book], () => TranslatedBooksArgs, {
    itemCache: {
      listArg: 'ids',
      matchBy: (book) => book.id,
      key: translatedBookKey,
      ttlMs: 60_000,
    },
  })
  getTranslatedBooks(requests: BatchRequest<TranslatedBooksArgs>[]) {
    return [];
  }
}

@Resolver(() => Book)
export class RenameResolver {
  // #region clear-one
  @Mutation(() => Book)
  async renameBook(@Args() { id, title }: RenameBookArgs) {
    const book = await db.books.rename(id, title); // Save first,
    await clearCache(bookKey, id); // then clear.
    return book;
  }
  // #endregion clear-one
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
  @BatchQuery(() => [Book], () => BooksArgs, {
    itemCache: {
      listArg: 'ids', // The argument with the list.
      matchBy: (book) => book.id, // The id that a book belongs to.
      key: bookKey, // The name of a book in the cache.
      ttlMs: 60_000, // 1 minute
    },
  })
  async getBooks(requests: BatchRequest<BooksArgs>[]) {
    // If book 1 is cached and a client asks for [1, 2], `ids` is only [2].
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

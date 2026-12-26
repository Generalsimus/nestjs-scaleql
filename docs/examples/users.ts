import { UnauthorizedException } from '@nestjs/common';
import { Resolver } from '@nestjs/graphql';
import { BatchModule, BatchQuery, type BatchRequest } from 'nestjs-scaleql';
import { Book, BooksArgs, db, Order, OrdersArgs, type User } from './shared.js';

// #region module
BatchModule.forRoot({
  redis: { url: 'redis://localhost:6379' },
  // Your guard has already set `req.user`.
  user: ({ req }: { req: { user?: User } }) => req.user,
});
// #endregion module

@Resolver(() => Order)
export class OrdersResolver {
  // #region private
  @BatchQuery(() => [Order], () => OrdersArgs)
  async getMyOrders(requests: BatchRequest<OrdersArgs, User>[]) {
    // The ids of all users in the batch. Guests have none.
    const userIds = requests.flatMap(({ user }) => user?.id ?? []);
    const orders = await db.orders.findByUsers(userIds);

    return requests.map(({ key, args, user }) => {
      if (!user) return { key, error: new UnauthorizedException() };
      const data = orders.filter(
        (order) =>
          order.userId === user.id &&
          (args.product == null || order.product === args.product),
      );
      return { key, data };
    });
  }
  // #endregion private
}

@Resolver(() => Book)
export class BooksResolver {
  // #region public
  @BatchQuery(() => [Book], () => BooksArgs, {
    key: ({ ids }) => ids.join(),
  })
  getBooks(requests: BatchRequest<BooksArgs>[]) {
    // The method stays the same.
    // #hide
    return [];
    // #show
  }
  // #endregion public
}

@Resolver(() => Book)
export class DraftsResolver {
  // #region group
  @BatchQuery(() => [Book], () => BooksArgs, {
    key: ({ ids }, user: User | null) => JSON.stringify([user?.role, ids]),
  })
  async getBooks(requests: BatchRequest<BooksArgs, User>[]) {
    const ids = new Set(requests.flatMap(({ args }) => args.ids));
    const books = await db.books.findByIds([...ids]);

    return requests.map(({ key, args, user }) => {
      const isAdmin = user?.role === 'admin';
      const data = books.filter(
        (book) => args.ids.includes(book.id) && (isAdmin || !book.isDraft),
      );
      return { key, data };
    });
  }
  // #endregion group
}

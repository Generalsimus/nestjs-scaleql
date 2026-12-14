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

  // #region group
  @BatchQuery(() => [Order], () => OrdersArgs, {
    key: ({ product }, user: User | null) =>
      JSON.stringify([
        user?.role === 'admin' ? 'admins' : `user:${user?.id}`,
        product,
      ]),
  })
  async getOrders(requests: BatchRequest<OrdersArgs, User>[]) {
    const users = requests.flatMap(({ user }) => user ?? []);
    // One admin in the batch is enough to need all orders.
    const orders = users.some(({ role }) => role === 'admin')
      ? await db.orders.findAll()
      : await db.orders.findByUsers(users.map(({ id }) => id));

    return requests.map(({ key, args, user }) => {
      if (!user) return { key, error: new UnauthorizedException() };
      const data = orders.filter(
        (order) =>
          (user.role === 'admin' || order.userId === user.id) &&
          (args.product == null || order.product === args.product),
      );
      return { key, data };
    });
  }
  // #endregion group
}

@Resolver(() => Book)
export class BooksResolver {
  // #region public
  @BatchQuery(() => [Book], () => BooksArgs, {
    key: ({ ids }) => ids.join(),
  })
  getBooks(requests: BatchRequest<BooksArgs>[]) {
    // ...
    // #endregion public
    return requests.map(({ key }) => ({ key, data: [] }));
  }
}

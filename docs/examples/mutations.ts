import { randomUUID } from 'node:crypto';
import { Resolver } from '@nestjs/graphql';
import { BatchMutation, type BatchRequest } from 'nestjs-scaleql';
import { CreateOrderArgs, db, Order, type User } from './shared.js';

@Resolver(() => Order)
export class OrdersResolver {
  // #region create
  @BatchMutation(() => Order, () => CreateOrderArgs)
  async createOrder(requests: BatchRequest<CreateOrderArgs, User>[]) {
    const orders = requests.map(({ args, user }) => ({
      id: randomUUID(),
      product: args.product,
      userId: user?.id ?? null,
    }));
    // One insert for the whole batch.
    await db.orders.insertMany(orders);

    return requests.map(({ key }, index) => ({ key, data: orders[index] }));
  }
  // #endregion create
}

@Resolver(() => Order)
export class OnceResolver {
  // #region once
  @BatchMutation(() => Order, () => CreateOrderArgs, {
    key: ({ product }) => product,
  })
  async createOrder(requests: BatchRequest<CreateOrderArgs, User>[]) {
    // The method stays the same.
    // #hide
    return [];
    // #show
  }
  // #endregion once
}

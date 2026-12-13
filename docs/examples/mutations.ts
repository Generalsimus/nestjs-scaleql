import { randomUUID } from 'node:crypto';
import { Resolver } from '@nestjs/graphql';
import { BatchMutation, type BatchRequest } from 'nestjs-scaleql';
import { CreateOrderArgs, db, Order, type User } from './shared.js';

@Resolver(() => Order)
export class OrdersResolver {
  // #region create
  @BatchMutation(() => Order, () => CreateOrderArgs)
  async createOrder(requests: BatchRequest<CreateOrderArgs, User>[]) {
    const responses = requests.map(({ key, args, user }) => ({
      key,
      data: {
        id: randomUUID(),
        product: args.product,
        userId: user?.id ?? null,
      },
    }));
    // One insert for the whole batch.
    await db.orders.insertMany(responses.map(({ data }) => data));
    return responses;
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
    // ...
    // #endregion once
    return requests.map(({ key }) => ({ key, error: new Error('Not shown') }));
  }
}

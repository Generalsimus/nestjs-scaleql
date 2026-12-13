import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BATCH_MODULE_OPTIONS,
  type BatchModuleOptions,
} from '../batch-module.options.js';
import type { BatchUser } from '../batch.types.js';

/** Finds out which user sent a request. */
@Injectable()
export class RequestUserService implements OnModuleInit {
  private readonly logger = new Logger(RequestUserService.name);

  constructor(
    @Inject(BATCH_MODULE_OPTIONS) private readonly options: BatchModuleOptions,
  ) {}

  onModuleInit(): void {
    if (this.options.user) return;
    this.logger.warn(
      'BatchModule has no `user` option, so all users share batches and cached data. ' +
        'Set it if your app has logins, or to `() => null` if everything is public.',
    );
  }

  /** Returns null for a guest. */
  find(graphqlContext: unknown): BatchUser | null {
    const user = this.options.user?.(graphqlContext) ?? null;
    // Without an id two users could look the same and share private data. This
    // also catches a promise. A getter doesn't count, as Redis can't store it.
    if (user && (!Object.hasOwn(user, 'id') || user.id == null)) {
      throw new Error(
        'The `user` option of BatchModule returned a user without a plain `id` field. Return e.g. `{ id: user.id }`, and not a promise',
      );
    }
    return user;
  }
}

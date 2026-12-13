import { Inject, Injectable } from '@nestjs/common';
import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchUser } from '../batch.types.js';
import {
  ItemCacheService,
  splitArgs,
  toArgs,
} from '../caching/item-cache.service.js';
import { hash } from '../serialization/hash.js';
import { dataUser, isForEveryone, type KeyOfUser } from '../users/data-user.js';
import { RequestUserService } from '../users/request-user.service.js';
import { scopeKey } from '../users/scope-key.js';
import type { Batch } from './batch-definition.js';
import { BatchService } from './batch.service.js';

/** Handles one client's request: finds its user and key, and the right cache. */
@Injectable()
export class RequestService {
  constructor(
    @Inject(BatchService) private readonly batches: BatchService,
    @Inject(ItemCacheService) private readonly items: ItemCacheService,
    @Inject(RequestUserService) private readonly users: RequestUserService,
  ) {}

  async run(
    batch: Batch,
    args: unknown,
    graphqlContext: unknown,
  ): Promise<unknown> {
    const { name, itemCache } = batch;
    const user = toDataUser(batch, args, this.users.find(graphqlContext));
    if (itemCache) {
      const hook = this.items.writeItems(name, itemCache);
      const ask = (missing: object) =>
        this.batches.run(
          { ...batch, hook },
          {
            key: toKey(batch, missing, user),
            args: missing,
            user,
            cacheTtlMs: 0,
          },
        );
      return this.items.run(batch, itemCache, toArgs(args), user, ask);
    }

    const key = toKey(batch, args, user);
    const cacheTtlMs = batch.ttlMs?.(args, key) ?? 0;
    assertWholeNumber(`${name}: ttlMs`, cacheTtlMs, 0);
    return this.batches.run(batch, { key, args, user, cacheTtlMs });
  }
}

function toKey(
  { key, alwaysPerUser }: Batch,
  args: unknown,
  user: BatchUser | null,
): string {
  if (key && !alwaysPerUser) return key(args, user);
  return scopeKey(user, key ? key(args, user) : hash(args));
}

/**
 * The user that the method gets. Only the developer's own keys can forget the
 * user, so the others are not checked.
 */
function toDataUser(
  { name, key, alwaysPerUser, itemCache }: Batch,
  args: unknown,
  user: BatchUser | null,
): BatchUser | null {
  if (!user || alwaysPerUser) return user;
  const requestKeys: KeyOfUser[] = key ? [(owner) => key(args, owner)] : [];
  const itemKeys: KeyOfUser[] = [];
  if (itemCache?.key) {
    const { key: itemKey } = itemCache;
    const { list, otherArgs } = splitArgs(itemCache, toArgs(args));
    for (const element of list) {
      itemKeys.push((owner) => itemKey(element, otherArgs, owner));
    }
  }

  const found = dataUser(user, [...requestKeys, ...itemKeys]);
  // Requests of two users would be merged, and their items cached as private.
  if (
    !found &&
    dataUser(user, requestKeys) === null &&
    itemKeys.some((itemKey) => !isForEveryone(itemKey, user))
  ) {
    throw new Error(
      `${name}: itemCache.key uses the user, but key doesn't. Add the user to key, or leave key out`,
    );
  }
  return found;
}

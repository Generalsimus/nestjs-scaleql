import type { BatchUser } from '../batch.types.js';

/** A key of one request, for any user. */
export type KeyOfUser = (user: BatchUser | null) => string;

/**
 * Returns the user that the method may see. When one of the keys is the same for
 * a guest, the answer or an item is shared with everyone, so the method gets no
 * user. A key that forgets the user then shows as a missing user, instead of
 * giving the data of one user to another.
 */
export function dataUser(
  user: BatchUser | null,
  keys: KeyOfUser[],
): BatchUser | null {
  return user && keys.some((key) => isForEveryone(key, user)) ? null : user;
}

/** Whether a guest has the same key as this user. */
export function isForEveryone(key: KeyOfUser, user: BatchUser): boolean {
  const userKey = key(user);
  try {
    return key(null) === userKey;
  } catch {
    // A key function that fails without a user clearly uses the user.
    return false;
  }
}

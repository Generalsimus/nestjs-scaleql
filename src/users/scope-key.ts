import type { BatchUser } from '../batch.types.js';
import { hash } from '../serialization/hash.js';

/**
 * Makes `key` belong to one user. Used where the developer wrote no key, so
 * requests and cached data of two users never mix by accident. All of `user`
 * counts: after a role change, nothing cached for the old role is used.
 *
 * Guests get a prefix too. Otherwise an arg that ends up in the key could be
 * written to look like the key of a user.
 */
export function scopeKey(user: BatchUser | null, key: string): string {
  return user ? `user:${hash(user)}:${key}` : `public:${key}`;
}

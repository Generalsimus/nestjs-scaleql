import { describe, expect, it } from 'vitest';
import { scopeKey } from '../src/users/scope-key.js';

describe('scopeKey', () => {
  it('gives the same user the same key', () => {
    const first = { id: 1, role: 'user' };
    const second = { role: 'user', id: 1 };
    expect(scopeKey(first, 'a')).toBe(scopeKey(second, 'a'));
  });

  it('does not let a guest write the key of a user', () => {
    const secret = scopeKey({ id: 1 }, 'a');
    expect(scopeKey(null, secret)).not.toBe(secret);
  });
});

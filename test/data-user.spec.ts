import { describe, expect, it } from 'vitest';
import { dataUser } from '../src/users/data-user.js';

describe('dataUser', () => {
  const ana = { id: 1 };

  it('keeps the user when every key uses the user', () => {
    expect(
      dataUser(ana, [(user) => `${user?.id}`, (user) => `b${user?.id}`]),
    ).toBe(ana);
  });

  it('hides the user when one key is the same for everyone', () => {
    expect(dataUser(ana, [() => 'a'])).toBeNull();
    expect(dataUser(ana, [(user) => `${user?.id}`, () => 'b'])).toBeNull();
  });

  it('keeps the user when a key fails for guests', () => {
    expect(dataUser(ana, [(user) => `${user!.id}`])).toBe(ana);
  });

  it('hides the user for one shared key when another fails for guests', () => {
    expect(dataUser(ana, [(user) => `${user!.id}`, () => 'b'])).toBeNull();
  });

  it('reports a key that fails for the user', () => {
    const broken = () => {
      throw new Error('broken key');
    };
    expect(() => dataUser(ana, [broken])).toThrow('broken key');
  });
});

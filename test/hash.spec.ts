import { describe, expect, it } from 'vitest';
import { hash } from '../src/serialization/hash.js';

const date = new Date(0);

describe('hash', () => {
  it.each([
    ['equal objects', { id: 1, tags: ['a'] }, { id: 1, tags: ['a'] }],
    [
      'another field order',
      { a: 1, b: { c: 2, d: 3 } },
      { b: { d: 3, c: 2 }, a: 1 },
    ],
    ['a missing and an undefined field', { id: 1 }, { id: 1, x: undefined }],
    [
      'text cut from a longer string',
      { t: '中文 some longer title'.slice(3) },
      { t: 'some longer title' },
    ],
    [
      'a number from a calculation',
      { n: [0.5].map((x) => x * 2)[0] },
      { n: 1 },
    ],
    [
      'one date used twice',
      { a: date, b: date },
      { a: new Date(0), b: new Date(0) },
    ],
  ])('is the same for %s', (_, a, b) => {
    expect(hash(a)).toBe(hash(b));
  });

  it.each([
    ['another value', { id: 1 }, { id: 2 }],
    ['a number and its text', { id: 1 }, { id: '1' }],
    ['null and a missing field', { id: null }, {}],
    ['another list order', { ids: [1, 2] }, { ids: [2, 1] }],
    ['one item and two', { ids: ['a,b'] }, { ids: ['a', 'b'] }],
    ['a date and its text', { at: date }, { at: date.toISOString() }],
    ['another date', { at: date }, { at: new Date(1) }],
    ['a BigInt and a number', { n: 1n }, { n: 1 }],
    ['another Map', { m: new Map([[1, 2]]) }, { m: new Map([[1, 3]]) }],
    ['another Buffer', { b: Buffer.from('a') }, { b: Buffer.from('b') }],
  ])('differs for %s', (_, a, b) => {
    expect(hash(a)).not.toBe(hash(b));
  });

  it('refuses values that hide what they hold', () => {
    class Hidden {
      #id = 1;
      get id() {
        return this.#id;
      }
    }
    expect(() => hash(new Hidden())).toThrow('type Hidden');
    expect(() => hash({ url: new URL('http://a') })).toThrow('type URL');
    expect(() => hash([() => 1])).toThrow('type function');
  });

  it('accepts an object of a class without any value', () => {
    class NoArgs {}
    expect(hash(new NoArgs())).toBe(hash({}));
  });
});

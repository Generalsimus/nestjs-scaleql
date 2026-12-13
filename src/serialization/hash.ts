import { createHash } from 'node:crypto';
import { encode } from './codec.js';

/** Built-in objects without fields that v8 stores completely. */
const STORABLE = new Set([
  'ArrayBuffer',
  'BigInt64Array',
  'BigUint64Array',
  'Boolean',
  'DataView',
  'Float32Array',
  'Float64Array',
  'Int16Array',
  'Int32Array',
  'Int8Array',
  'Map',
  'Number',
  'RegExp',
  'Set',
  'String',
  'Uint16Array',
  'Uint32Array',
  'Uint8Array',
  'Uint8ClampedArray',
]);

/**
 * Equal values always give the same hash, whatever the order of their fields.
 * Throws for a value that hides what it holds, because two of them would look
 * the same.
 */
export function hash(value: unknown): string {
  return createHash('sha256').update(toStableString(value)).digest('hex');
}

// v8's output can't be hashed directly: it depends on field order and on how
// the engine happens to store a string or number.
function toStableString(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw unreadable(typeof value);
  }
  if (value === null || typeof value !== 'object') return String(value);
  if (value instanceof Date) return `Date(${value.getTime()})`;
  if (Array.isArray(value)) return `[${value.map(toStableString).join()}]`;

  const type = Object.prototype.toString.call(value).slice(8, -1);
  if (STORABLE.has(type)) return `v8(${encode(value)})`;
  if (type !== 'Object') throw unreadable(type);

  const entries = Object.entries(value);
  if (entries.length === 0 && hasGetters(value)) {
    throw unreadable(value.constructor.name);
  }
  const fields = entries
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, field]) => `${JSON.stringify(name)}:${toStableString(field)}`);
  return `{${fields.join()}}`;
}

/** Whether the class of the object has getters, e.g. for private fields. */
function hasGetters(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!prototype || prototype === Object.prototype) return false;
  return Object.values(Object.getOwnPropertyDescriptors(prototype)).some(
    ({ get }) => get,
  );
}

function unreadable(type: string): TypeError {
  return new TypeError(
    `Can't compare values of type ${type}. Use plain values such as text, numbers, dates, lists and objects with fields`,
  );
}

import { inspect } from 'node:util';

/** JavaScript can throw anything. Never fails itself. */
export function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  try {
    return new Error(typeof value === 'string' ? value : inspect(value));
  } catch {
    return new Error('Unknown error');
  }
}

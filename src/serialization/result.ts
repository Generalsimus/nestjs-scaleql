import { decode, encode } from './codec.js';
import { fromWireError, toWireError, type WireError } from './wire-error.js';

/** The data of a request, or the error it failed with. */
export interface Result {
  data?: unknown;
  error?: Error;
}

interface WireResult {
  data?: unknown;
  error?: WireError;
}

/** Throws when the data has something that can't be stored, such as a function. */
export function encodeResult({ data, error }: Result): string {
  const wire: WireResult = error ? { error: toWireError(error) } : { data };
  try {
    return encode(wire);
  } catch (cause) {
    if (!error) throw cause;
    return encode({ error: toWireError(error, { withDetails: false }) });
  }
}

export function decodeResult(message: string): Result {
  const { data, error } = decode<WireResult>(message);
  return error ? { error: fromWireError(error) } : { data };
}

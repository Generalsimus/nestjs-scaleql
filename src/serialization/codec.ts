import { deserialize, serialize } from 'node:v8';

// v8 serialization instead of JSON, so Date, BigInt, Map and undefined survive
// the trip through Redis.
export function encode(value: unknown): string {
  return serialize(value).toString('base64');
}

export function decode<T>(message: string): T {
  return deserialize(Buffer.from(message, 'base64'));
}

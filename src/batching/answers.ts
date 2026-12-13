import type { Logger } from '@nestjs/common';
import { assertWholeNumber } from '../assert-whole-number.js';
import type { BatchErrorTtlFunction } from '../batch.types.js';
import { encodeResult } from '../serialization/result.js';
import { toError } from '../serialization/to-error.js';
import type { BatchResult } from './execute-batch.js';

/** A result, ready to send to the clients and to cache. */
export interface Answer {
  message: string;
  /** 0 when it is not cached. */
  ttlMs: number;
}

/**
 * Data is cached for `cacheTtlMs`. An error that the method returned for this
 * request is cached as long as `errorTtlMs` says, if the data would be cached
 * too. A failure of the whole method never is: the next batch may work.
 */
export function toAnswer(
  name: string,
  { data, error, isFailure }: BatchResult,
  cacheTtlMs: number,
  errorTtlMs: BatchErrorTtlFunction,
  logger: Logger,
): Answer {
  if (error) {
    const ttlMs =
      isFailure || cacheTtlMs === 0
        ? 0
        : toErrorTtlMs(name, error, errorTtlMs, logger);
    return { message: encodeResult({ error }), ttlMs };
  }
  try {
    return { message: encodeResult({ data }), ttlMs: cacheTtlMs };
  } catch (cause) {
    const reason = `${name}: the data can't be sent through Redis: ${toError(cause).message}`;
    logger.error(reason);
    return { message: encodeResult({ error: new Error(reason) }), ttlMs: 0 };
  }
}

/** A wrong time must not hide the error from the client, so it is logged. */
function toErrorTtlMs(
  name: string,
  error: Error,
  errorTtlMs: BatchErrorTtlFunction,
  logger: Logger,
): number {
  try {
    const ttlMs = errorTtlMs(error);
    assertWholeNumber(`${name}: errorTtlMs`, ttlMs, 0);
    return ttlMs;
  } catch (cause) {
    logger.error(toError(cause).message);
    return 0;
  }
}

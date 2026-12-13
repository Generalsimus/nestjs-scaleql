import type { Logger } from '@nestjs/common';
import type {
  BatchMethod,
  BatchRequest,
  BatchResponse,
} from '../batch.types.js';
import type { Result } from '../serialization/result.js';
import { toError } from '../serialization/to-error.js';

export interface BatchResult extends Result {
  /** The error was not returned for this request: the method itself failed. */
  isFailure?: boolean;
}

/**
 * Runs the method once, with requests that have the same key merged. The result
 * has an entry for every key: an error if the method failed or left it out.
 */
export async function executeBatch(
  name: string,
  requests: BatchRequest<unknown>[],
  method: BatchMethod<unknown>,
  logger: Logger,
): Promise<Map<string, BatchResult>> {
  const unique = mergeByKey(requests);
  const results = new Map<string, BatchResult>();
  let failure = new Error(
    `${name} returned no response for this request's key`,
  );

  try {
    const responses: BatchResponse<unknown>[] = await method(
      [...unique.values()].map(({ key, args, user }) => ({ key, args, user })),
    );
    if (!Array.isArray(responses)) {
      throw new Error(`${name} must return a list of { key, data }`);
    }
    for (const response of responses) {
      if (!unique.has(response?.key)) {
        logger.error(`${name} returned an unknown key: ${response?.key}`);
      } else if (results.has(response.key)) {
        logger.error(`${name} returned a key twice: ${response.key}`);
      } else {
        const { key, data, error } = response;
        results.set(key, error ? { error: toError(error) } : { data });
      }
    }
  } catch (cause) {
    failure = toError(cause);
    logger.error(
      `${name} failed for a batch of ${requests.length}`,
      failure.stack,
    );
  }

  for (const key of unique.keys()) {
    if (!results.has(key))
      results.set(key, { error: failure, isFailure: true });
  }
  return results;
}

/** Keeps the first request of every key. */
export function mergeByKey<TRequest extends { key: string }>(
  requests: TRequest[],
): Map<string, TRequest> {
  const unique = new Map<string, TRequest>();
  for (const request of requests) {
    if (!unique.has(request.key)) unique.set(request.key, request);
  }
  return unique;
}

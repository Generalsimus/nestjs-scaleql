import { createHash } from 'node:crypto';
import type { RedisClient } from './create-client.js';

/** A Lua script for one Redis key. Redis runs it in one atomic step. */
export class Script {
  private readonly sha: string;

  constructor(private readonly source: string) {
    this.sha = createHash('sha1').update(source).digest('hex');
  }

  /** Sends the source only when this Redis server doesn't have it yet. */
  async run(
    client: RedisClient,
    key: string,
    ...args: (string | number)[]
  ): Promise<unknown> {
    try {
      return await client.evalsha(this.sha, 1, key, ...args);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('NOSCRIPT')) {
        throw error;
      }
      return client.eval(this.source, 1, key, ...args);
    }
  }
}

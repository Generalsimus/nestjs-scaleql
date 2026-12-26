import { Script } from './script.js';

/**
 * Replaces a value, if it is still the same one.
 *
 * Args: the current value, the new one, and milliseconds to keep it.
 */
export const REPLACE = new Script(`
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
return 1
`);

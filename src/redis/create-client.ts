import { Cluster, type ClusterOptions, Redis, type RedisOptions } from 'ioredis';
import type { BatchRedisOptions } from '../batch-module.options.js';

export type RedisClient = Redis | Cluster;

/** Without an answer for this long, the connection counts as dead. */
export const SOCKET_TIMEOUT_MS = 5_000;

/**
 * Never sent together with others by ioredis. The queue scripts are grouped
 * already, and would only wait longer. A ping would fail at once when a cluster
 * is not up yet, instead of waiting for it.
 */
const SENT_ALONE = ['evalsha', 'eval', 'ping'];

/** Creates a client that connects when it is first used. */
export function createClient({ url, cluster, ...settings }: BatchRedisOptions, overrides: RedisOptions = {}): RedisClient {
  const options: RedisOptions = {
    socketTimeout: SOCKET_TIMEOUT_MS,
    // Sends the cache reads and writes of one moment together: Redis then needs
    // much less CPU for many small ones, such as the items of a list.
    enableAutoPipelining: true,
    // A command fails soon after the connection is lost, instead of when Redis is
    // back. With 0, a command that is sent again after a failover would fail too.
    maxRetriesPerRequest: 1,
    // After a failover the old main server only allows reading. It refused the
    // command, so sending it again to the new one is safe.
    reconnectOnError: (error) => (error.message.includes('READONLY') ? 2 : false),
    ...settings,
    ...overrides,
    autoPipeliningIgnoredCommands: [...SENT_ALONE, ...(settings.autoPipeliningIgnoredCommands ?? [])],
    lazyConnect: true,
    // Resending after a dropped connection could run a mutation twice.
    autoResendUnfulfilledCommands: false,
    stringNumbers: false,
  };
  const redis = url ? new Redis(url, options) : new Redis(options);
  return cluster ? toCluster(redis.options) : redis;
}

/** Takes the parsed options of a client that never connects. */
function toCluster({ host, port, username, password, tls, connectionName, connectTimeout, commandTimeout, socketTimeout, keepAlive, family, enableAutoPipelining, autoPipeliningIgnoredCommands }: RedisOptions): Cluster {
  const options: ClusterOptions = {
    lazyConnect: true,
    enableAutoPipelining,
    autoPipeliningIgnoredCommands,
    // Trying again could run a mutation twice.
    retryDelayOnFailover: 0,
    redisOptions: {
      username,
      password,
      tls,
      connectionName,
      connectTimeout,
      commandTimeout,
      socketTimeout,
      keepAlive,
      family,
      autoResendUnfulfilledCommands: false,
    },
  };
  // A certificate is for the name of the server, not for its IP address.
  if (tls) options.dnsLookup = (name, callback) => callback(null, name);
  return new Cluster([{ host, port }], options);
}

/** For error messages. Never contains the password. */
export function addressOf({ url, host, port, path }: BatchRedisOptions): string {
  if (url) return new URL(url).host;
  return path ?? `${host ?? 'localhost'}:${port ?? 6379}`;
}

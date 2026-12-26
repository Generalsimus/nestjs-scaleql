import { type AddressInfo, connect, createServer, type Server, type Socket } from 'node:net';
import type { BatchRedisOptions } from '../../src/index.js';
import { redisOptions, redisUrl } from './start-app.js';

/** Stands between a server and Redis, so a test can break their connection. */
export class RedisProxy {
  private readonly sockets = new Set<Socket>();
  private server?: Server;
  private port = 0;

  /** The settings for an app that connects through it. */
  get options(): BatchRedisOptions {
    const url = new URL(redisUrl);
    url.host = `127.0.0.1:${this.port}`;
    return { ...redisOptions, url: url.href };
  }

  /** Lets connections through, on the same port each time. */
  async open(): Promise<void> {
    const { hostname, port } = new URL(redisUrl);
    const server = createServer((client) => {
      const redis = connect(Number(port), hostname);
      client.pipe(redis).pipe(client);
      for (const socket of [client, redis]) {
        this.sockets.add(socket);
        socket.on('error', () => {});
        socket.on('close', () => {
          this.sockets.delete(socket);
          client.destroy();
          redis.destroy();
        });
      }
    });
    this.server = server;
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.port = (server.address() as AddressInfo).port;
  }

  /** The connections stay open, but nothing gets through. */
  freeze(): void {
    for (const socket of this.sockets) socket.unpipe().pause();
  }

  /** Cuts the connections and refuses new ones. */
  async close(): Promise<void> {
    const closed = new Promise((resolve) => this.server?.close(resolve));
    for (const socket of this.sockets) socket.destroy();
    await closed;
  }
}

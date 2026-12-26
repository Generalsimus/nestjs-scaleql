import type { RedisConnections } from '../redis/redis-connections.js';

/** Most connections that are lost for a moment are back before this. */
const STARTS_AFTER_MS = 1_000;

/** Knows whether Redis is away for longer than a moment. */
export class Outage {
  isActive = false;
  private timer?: NodeJS.Timeout;
  private onChange: (isActive: boolean) => void = () => {};

  constructor(private readonly connections: RedisConnections) {
    for (const client of [connections.commands, connections.replies]) {
      client.on('close', () => this.expect());
    }
    // A Redis that hangs takes connections too, but they never get ready.
    connections.onReconnect(() => this.decide(false));
  }

  /** Starts to count. Also for an app that starts while Redis is away. */
  expect(): void {
    if (this.isDecided) return;
    this.timer ??= setTimeout(() => this.decide(true), STARTS_AFTER_MS).unref();
  }

  /** Calls back when an outage starts, and when it is over. */
  watch(onChange: (isActive: boolean) => void): void {
    this.onChange = onChange;
  }

  /** Whether Redis is there, or it is clear that it is away. */
  get isDecided(): boolean {
    return this.isActive || this.connections.areBothReady;
  }

  private decide(isActive: boolean): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const isChanged = this.isActive !== isActive;
    this.isActive = isActive;
    if (isChanged) this.onChange(isActive);
  }
}

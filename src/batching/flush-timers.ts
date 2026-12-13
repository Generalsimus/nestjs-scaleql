/**
 * How much later a server looks after a batch that another server started. It
 * finds nothing then, unless that server has gone away.
 */
export const BACKUP_MS = 100;

/** One timer per queue, for the batch that waits there. */
export class FlushTimers {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  /** Replaces the timer of this queue: an earlier batch is already running. */
  set(queue: string, delayMs: number, flush: () => void): void {
    clearTimeout(this.timers.get(queue));
    this.timers.set(
      queue,
      setTimeout(() => {
        this.timers.delete(queue);
        flush();
      }, delayMs),
    );
  }

  /** Keeps the timer of this queue if there is one. */
  setIfNone(queue: string, delayMs: number, flush: () => void): void {
    if (!this.timers.has(queue)) this.set(queue, delayMs, flush);
  }

  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

/**
 * How much later a server looks after a batch that another server started. It
 * finds nothing then, unless that server has gone away.
 */
export const BACKUP_MS = 100;

/** One timer per place where a queue is, for the batch that waits there. */
export class FlushTimers {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  /** Replaces the timer of this place: an earlier batch is already running. */
  set(place: string, delayMs: number, flush: () => void): void {
    clearTimeout(this.timers.get(place));
    this.timers.set(
      place,
      setTimeout(() => {
        this.timers.delete(place);
        flush();
      }, delayMs),
    );
  }

  /** Keeps the timer of this place if there is one. */
  setIfNone(place: string, delayMs: number, flush: () => void): void {
    if (!this.timers.has(place)) this.set(place, delayMs, flush);
  }

  clear(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

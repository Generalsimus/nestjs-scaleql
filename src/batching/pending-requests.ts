import type { Result } from '../serialization/result.js';
import type { TraceContext } from '../tracing/trace-context.js';
import type { TracedSpan } from '../tracing/traced-span.js';

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
  wait?: TracedSpan;
  /** Sends the request when Redis is back. Set if it was not sent, or may run again. */
  askAgain?: () => void;
}

/** The client requests this server is holding until their replies arrive. */
export class PendingRequests {
  private readonly requests = new Map<number, PendingRequest>();
  private lastId = 0;

  get size(): number {
    return this.requests.size;
  }

  /** False when the client has its answer already, such as a timeout. */
  has(id: number): boolean {
    return this.requests.has(id);
  }

  /**
   * `result` settles with the reply, or fails with `timeoutMessage`. `wait` ends
   * at the same time.
   */
  add(timeoutMs: number, timeoutMessage: string, wait?: TracedSpan): { id: number; result: Promise<unknown> } {
    const id = ++this.lastId;
    const result = new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(
        () => this.settle(id, { error: new Error(timeoutMessage) }),
        timeoutMs,
      );
      this.requests.set(id, { resolve, reject, timeout, wait });
    });
    return { id, result };
  }

  /** Kept only here, so it is gone when the client gives up. */
  setAskAgain(id: number, askAgain: () => void): void {
    const request = this.requests.get(id);
    if (request) request.askAgain = askAgain;
  }

  /** Does nothing when the request was sent again since `setAskAgain`. */
  askAgain(id: number, askAgain: () => void): void {
    const request = this.requests.get(id);
    if (request?.askAgain !== askAgain) return;
    request.askAgain = undefined;
    askAgain();
  }

  /** For when Redis is back. The first answer counts, if a request was not lost after all. */
  askAllAgain(): void {
    for (const [id, { askAgain }] of this.requests) {
      if (askAgain) this.askAgain(id, askAgain);
    }
  }

  /** Ignores replies that arrive after the timeout. */
  settle(id: number, { data, error }: Result, batchTrace?: TraceContext): void {
    const request = this.requests.get(id);
    if (!request) return;
    this.requests.delete(id);
    clearTimeout(request.timeout);
    request.wait?.end(error, batchTrace);
    if (error) request.reject(error);
    else request.resolve(data);
  }

  rejectAll(error: Error): void {
    for (const id of [...this.requests.keys()]) this.settle(id, { error });
  }
}

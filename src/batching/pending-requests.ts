import type { Result } from '../serialization/result.js';

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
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

  /** `result` settles with the reply, or fails with `timeoutMessage`. */
  add(
    timeoutMs: number,
    timeoutMessage: string,
  ): { id: number; result: Promise<unknown> } {
    const id = ++this.lastId;
    const result = new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(
        () => this.settle(id, { error: new Error(timeoutMessage) }),
        timeoutMs,
      );
      this.requests.set(id, { resolve, reject, timeout });
    });
    return { id, result };
  }

  /** Ignores replies that arrive after the timeout. */
  settle(id: number, { data, error }: Result): void {
    const request = this.requests.get(id);
    if (!request) return;
    this.requests.delete(id);
    clearTimeout(request.timeout);
    if (error) request.reject(error);
    else request.resolve(data);
  }

  rejectAll(error: Error): void {
    for (const id of [...this.requests.keys()]) this.settle(id, { error });
  }
}

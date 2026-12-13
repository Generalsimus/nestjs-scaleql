/** Work that has to be finished before this server stops. */
export class RunningWork {
  private readonly running = new Set<Promise<void>>();

  add(work: Promise<void>): void {
    this.running.add(work);
    void work.finally(() => this.running.delete(work));
  }

  /** Work can start more: a batch that was taken still has to run. */
  async finish(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }
}

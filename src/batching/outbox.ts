/** So that one call to Redis never gets too big. */
const MAX_ITEMS = 500;

/**
 * Collects what arrives in the same moment, so it goes to Redis in one call. No
 * request waits for this: the list is sent as soon as Node.js has handled what
 * is there already.
 */
export class Outbox<TItem> {
  private readonly lists = new Map<string, TItem[]>();

  add(queue: string, item: TItem, send: (items: TItem[]) => void): void {
    const waiting = this.lists.get(queue);
    if (waiting && waiting.length < MAX_ITEMS) {
      waiting.push(item);
      return;
    }
    const items = [item];
    this.lists.set(queue, items);
    setImmediate(() => {
      if (this.lists.get(queue) === items) this.lists.delete(queue);
      send(items);
    });
  }
}

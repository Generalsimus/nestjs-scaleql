import { useEffect, useReducer, useRef } from 'react';

// Far slower than real life, so people can follow it.
const TRAVEL_MS = 900;
const WAIT_MS = 1500;
const BOOKS = 3;

/** One request on its way to Redis, or on to the method. */
interface Train {
  id: number;
  book: number;
  path: SVGPathElement;
  startsAt: number;
  arrive: () => void;
  /** Missing until it departs. */
  position?: DOMPoint;
}

export interface BatchSimulation {
  trains: readonly Train[];
  /** How many requests wait in Redis, by book. */
  waiting: ReadonlyMap<number, number>;
  message: string;
  send: (lines: SVGPathElement[], out: SVGPathElement, count: number) => void;
}

/** Plays what the package does: collect, merge, and run once. */
export function useBatchSimulation(): BatchSimulation {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const simulation = useRef<Simulation>(null);
  simulation.current ??= new Simulation(redraw);

  useEffect(() => () => simulation.current?.stop(), []);
  return simulation.current;
}

class Simulation implements BatchSimulation {
  trains: Train[] = [];
  waiting = new Map<number, number>();
  message = 'Send some requests and watch them become one call.';
  private nextId = 0;
  private frame = 0;
  private timer = 0;

  constructor(private readonly redraw: () => void) {}

  send = (lines: SVGPathElement[], out: SVGPathElement, count: number) => {
    for (let i = 0; i < count; i++) {
      const server = count === 1 ? randomBelow(lines.length) : i % lines.length;
      const book = 1 + randomBelow(BOOKS);
      this.depart(lines[server], book, i * 70, () => this.join(book, out));
    }
  };

  stop(): void {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = this.timer = 0;
    this.trains = [];
    this.waiting.clear();
  }

  private join(book: number, out: SVGPathElement): void {
    this.waiting.set(book, (this.waiting.get(book) ?? 0) + 1);
    this.timer ||= window.setTimeout(() => this.runBatch(out), WAIT_MS);
  }

  private runBatch(out: SVGPathElement): void {
    this.timer = 0;
    const books = [...this.waiting.keys()];
    const asked = [...this.waiting.values()].reduce((sum, n) => sum + n, 0);
    this.waiting.clear();

    let left = books.length;
    books.forEach((book, index) =>
      this.depart(out, book, index * 130, () => {
        if (--left > 0) return;
        this.message =
          `${count(asked, 'client')} asked. ` +
          `Your method ran once, with ${count(books.length, 'request')}.`;
      }),
    );
    this.redraw();
  }

  private depart(
    path: SVGPathElement,
    book: number,
    delay: number,
    arrive: () => void,
  ): void {
    const startsAt = performance.now() + (prefersCalm() ? 0 : delay);
    this.trains.push({ id: this.nextId++, book, path, startsAt, arrive });
    this.frame ||= requestAnimationFrame(this.move);
  }

  private move = (now: number): void => {
    const duration = prefersCalm() ? 1 : TRAVEL_MS;
    const arrived: Train[] = [];
    for (const train of this.trains) {
      const progress = (now - train.startsAt) / duration;
      if (progress >= 1) arrived.push(train);
      else if (progress >= 0) train.position = pointAt(train.path, progress);
    }
    this.trains = this.trains.filter((train) => !arrived.includes(train));
    this.frame = 0;
    arrived.forEach((train) => train.arrive());
    if (this.trains.length > 0) {
      this.frame ||= requestAnimationFrame(this.move);
    }
    this.redraw();
  };
}

function pointAt(path: SVGPathElement, progress: number): DOMPoint {
  const eased = progress * progress * (3 - 2 * progress);
  return path.getPointAtLength(path.getTotalLength() * eased);
}

function prefersCalm(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function randomBelow(limit: number): number {
  return Math.floor(Math.random() * limit);
}

function count(amount: number, noun: string): string {
  return `${amount} ${noun}${amount === 1 ? '' : 's'}`;
}

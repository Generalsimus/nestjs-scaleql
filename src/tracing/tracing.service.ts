import { Injectable } from '@nestjs/common';
import type { Context, Tracer } from '@opentelemetry/api';
import type { BatchResult } from '../batching/execute-batch.js';
import type { QueuedRequest } from '../redis/redis-transport.js';
import type { OpenTelemetry } from './load-open-telemetry.js';
import { isRecorded, toSpanContext, type TraceContext } from './trace-context.js';
import { TracedSpan } from './traced-span.js';

/** OpenTelemetry keeps no more than 128 links of a span by default. */
const MAX_LINKS = 100;

type BatchResults = Map<string, BatchResult>;

/**
 * Records with OpenTelemetry how long requests wait and what runs for them.
 * Does nothing in an app that doesn't use it.
 */
@Injectable()
export class Tracing {
  private readonly tracer?: Tracer;

  constructor(
    private readonly api?: OpenTelemetry,
    version?: string,
  ) {
    this.tracer = api?.trace.getTracer('nestjs-scaleql', version);
  }

  /** The time until a client's request has the answer of its batch. */
  startWait(name: string): TracedSpan | undefined {
    if (!this.api || !this.tracer) return undefined;
    const kind = this.api.SpanKind.CLIENT;
    const span = this.tracer.startSpan(`wait ${name}`, { kind });
    // Not valid when the app has the library, but never starts it.
    return this.api.isSpanContextValid(span.spanContext()) ? new TracedSpan(span) : undefined;
  }

  /**
   * Runs the batch. What it does, such as a query to the database, is recorded
   * inside its span. `trace` is that span, for the requests that wait for it.
   */
  async runBatch(name: string, requests: QueuedRequest[], run: () => Promise<BatchResults>): Promise<{ results: BatchResults; trace?: TraceContext }> {
    if (!this.api || !this.tracer) return { results: await run() };
    const traces = requests.flatMap(({ trace }) => trace ?? []);
    if (traces.length === 0) return { results: await run() };

    // A span has one parent only, so the other requests are links.
    const [first = traces[0], ...others] = traces.filter(isRecorded);
    const { context, trace, SpanKind } = this.api;
    const parent = toParent(this.api, first);
    const span = this.tracer.startSpan(`batch ${name}`, {
      kind: SpanKind.SERVER,
      attributes: { 'scaleql.batch.request_count': requests.length },
      links: others.slice(0, MAX_LINKS).map((other) => ({ context: toSpanContext(other) })),
    }, parent);

    const results = await context.with(trace.setSpan(parent, span), run);

    span.setAttribute('scaleql.batch.unique_request_count', results.size);
    const failure = [...results.values()].find(({ isFailure }) => isFailure);
    const batch = new TracedSpan(span);
    batch.end(failure?.error);
    return { results, trace: batch.trace };
  }
}

function toParent({ createTraceState, ROOT_CONTEXT, trace }: OpenTelemetry, parent: TraceContext): Context {
  return trace.setSpanContext(ROOT_CONTEXT, {
    ...toSpanContext(parent),
    traceState: createTraceState(parent.tracestate),
  });
}

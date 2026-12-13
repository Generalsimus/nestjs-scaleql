import type { SpanContext } from '@opentelemetry/api';

/** A span as text, in the standard format of the two W3C headers. */
export interface TraceContext {
  /** `00-<trace id>-<span id>-<flags>` */
  traceparent: string;
  /** What tracing tools add for themselves. Most add nothing. */
  tracestate?: string;
}

/** The flag of a span that is recorded. Apps can record only a part of them. */
const RECORDED = 1;

export function toTraceContext({ traceId, spanId, traceFlags, traceState }: SpanContext): TraceContext {
  const flags = traceFlags.toString(16).padStart(2, '0');
  const traceparent = `00-${traceId}-${spanId}-${flags}`;
  const tracestate = traceState?.serialize();
  return tracestate ? { traceparent, tracestate } : { traceparent };
}

/** Without `tracestate`, which only the parent of a span needs. */
export function toSpanContext({ traceparent }: TraceContext): SpanContext {
  const [, traceId, spanId] = traceparent.split('-');
  return { traceId, spanId, traceFlags: readFlags(traceparent), isRemote: true };
}

export function isRecorded({ traceparent }: TraceContext): boolean {
  return (readFlags(traceparent) & RECORDED) === RECORDED;
}

/** The last two characters. */
function readFlags(traceparent: string): number {
  return parseInt(traceparent.slice(-2), 16);
}

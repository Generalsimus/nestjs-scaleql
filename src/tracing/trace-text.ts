import type { SpanContext } from '@opentelemetry/api';

/** `00-<trace id>-<span id>-<01 when recorded>`, as in the HTTP header. */
export function toTraceText({
  traceId,
  spanId,
  traceFlags,
}: SpanContext): string {
  return `00-${traceId}-${spanId}-0${traceFlags & 1}`;
}

export function parseTrace(text: string): SpanContext {
  const [, traceId, spanId] = text.split('-');
  return {
    traceId,
    spanId,
    traceFlags: isRecorded(text) ? 1 : 0,
    isRemote: true,
  };
}

/** Apps can record only a part of their requests. */
export function isRecorded(text: string): boolean {
  return text.endsWith('-01');
}

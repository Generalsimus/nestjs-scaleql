import type { Span } from '@opentelemetry/api';
import { isRecorded, toSpanContext, toTraceContext, type TraceContext } from './trace-context.js';

/** `SpanStatusCode.ERROR`. The library is loaded only in apps that have it. */
const ERROR = 2;

/** A span that other servers can be told about. */
export class TracedSpan {
  readonly trace: TraceContext;

  constructor(private readonly span: Span) {
    this.trace = toTraceContext(span.spanContext());
  }

  /** `linkTo` is another span that belongs to this one. */
  end(error?: Error, linkTo?: TraceContext): void {
    // Older versions of OpenTelemetry can't add links later.
    if (linkTo && isRecorded(linkTo)) {
      this.span.addLink?.({ context: toSpanContext(linkTo) });
    }
    if (error) {
      // Not the message: it could have private data.
      this.span.setAttribute('error.type', error.name);
      this.span.setStatus({ code: ERROR });
    }
    this.span.end();
  }
}

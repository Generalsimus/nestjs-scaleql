import type { Span } from '@opentelemetry/api';
import { isRecorded, parseTrace, toTraceText } from './trace-text.js';

/** `SpanStatusCode.ERROR`. The library is loaded only in apps that have it. */
const ERROR = 2;

/** A span that other servers can be told about. */
export class TracedSpan {
  readonly trace: string;

  constructor(private readonly span: Span) {
    this.trace = toTraceText(span.spanContext());
  }

  /** `linkTo` is the trace of another span that belongs to this one. */
  end(error?: Error, linkTo?: string): void {
    // Older versions of OpenTelemetry can't add links later.
    if (linkTo && isRecorded(linkTo)) {
      this.span.addLink?.({ context: parseTrace(linkTo) });
    }
    if (error) {
      // Not the message: it could have private data.
      this.span.setAttribute('error.type', error.name);
      this.span.setStatus({ code: ERROR });
    }
    this.span.end();
  }
}

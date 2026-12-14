import { setTimeout as sleep } from 'node:timers/promises';
import { context, createTraceState, SpanKind, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, ParentBasedSampler, type ReadableSpan, type Sampler, SamplingDecision, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { Resolver } from '@nestjs/graphql';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BatchQuery, type BatchRequest } from '../src/index.js';
import { Transport } from '../src/storage/transport.js';
import { ModeArgs, isMemory, newPrefix, startApp } from './support/start-app.js';

const exporter = new InMemorySpanExporter();
let isRecorded = true;
const sampler: Sampler = {
  shouldSample: () => ({
    decision: isRecorded ? SamplingDecision.RECORD_AND_SAMPLED : SamplingDecision.NOT_RECORD,
    // As a tracing tool does that adds its own data.
    traceState: createTraceState('vendor=1'),
  }),
};
const provider = new TracerProvider({
  sampler: new ParentBasedSampler({ root: sampler }),
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});

const spansNamed = (name: string): ReadableSpan[] => exporter.getFinishedSpans().filter((span) => span.name === name);
const idOf = (span: ReadableSpan) => span.spanContext().spanId;
const linksOf = (span: ReadableSpan) => span.links.map((link) => link.context.spanId);

@Resolver()
class TracedResolver {
  @BatchQuery(() => [String], () => ModeArgs, {
    key: ({ mode }) => mode,
    maxWaitMs: 100,
    maxBatchWeight: 200,
    cacheTtlMs: ({ mode }) => (mode === 'cached' ? 5_000 : 0),
  })
  async traced(requests: BatchRequest<ModeArgs>[]) {
    await sleep(5);
    // Stands for a query to the database.
    trace.getTracer('test').startSpan('SELECT').end();
    if (requests.some(({ args }) => args.mode === 'fail')) {
      throw new TypeError('secret');
    }
    return requests.map(({ key }) => ({ key, data: [key] }));
  }
}

const WAIT = 'wait TracedResolver.traced';
const BATCH = 'batch TracedResolver.traced';

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager());
});

beforeEach(() => {
  trace.setGlobalTracerProvider(provider);
  isRecorded = true;
  exporter.reset();
});

afterAll(async () => {
  await provider.shutdown();
  trace.disable();
  context.disable();
});

describe('tracing', () => {
  it.skipIf(isMemory)('connects the requests of two servers with their batch', async () => {
    const prefix = newPrefix();
    const first = await startApp([TracedResolver], { prefix });
    const second = await startApp([TracedResolver], { prefix });
    await Promise.all([
      first.ask('{ traced(mode: "a") }'),
      second.ask('{ traced(mode: "a") }'),
      second.ask('{ traced(mode: "b") }'),
    ]);

    const waits = spansNamed(WAIT);
    const [batch, ...otherBatches] = spansNamed(BATCH);
    expect(waits).toHaveLength(3);
    expect(otherBatches).toEqual([]);
    expect(batch.attributes).toEqual({
      'scaleql.batch.request_count': 3,
      'scaleql.batch.unique_request_count': 2,
    });
    // One request is the parent, and the others are links.
    expect([batch.parentSpanContext?.spanId, ...linksOf(batch)].sort()).toEqual(waits.map(idOf).sort());
    // Every request leads to the batch, also those of the other server.
    for (const wait of waits) expect(linksOf(wait)).toEqual([idOf(batch)]);

    // Each waits for the answer of the batch: a request and its response.
    for (const wait of waits) expect(wait.kind).toBe(SpanKind.CLIENT);
    expect(batch.kind).toBe(SpanKind.SERVER);
    expect(batch.spanContext().traceState?.serialize()).toBe('vendor=1');
    expect(batch.instrumentationScope).toMatchObject({
      name: 'nestjs-scaleql',
      version: expect.stringMatching(/^\d+\.\d+\.\d+/),
    });

    const [select] = spansNamed('SELECT');
    expect(select.parentSpanContext?.spanId).toBe(idOf(batch));
  });

  it('marks a failure, without its message', async () => {
    const { ask } = await startApp([TracedResolver]);
    expect(await ask('{ traced(mode: "fail") }')).toBe('secret');
    for (const span of [...spansNamed(WAIT), ...spansNamed(BATCH)]) {
      expect(span.status).toEqual({ code: 2 });
      expect(span.attributes['error.type']).toBe('TypeError');
    }
    expect(spansNamed(BATCH)).toHaveLength(1);
  });

  it('ends the wait of a request that gets no answer', async () => {
    const { app, ask } = await startApp([TracedResolver], { timeoutMs: 200 });
    const transport = app.get(Transport, { strict: false });
    transport.reply = async () => {};
    expect(await ask('{ traced(mode: "a") }')).toContain('no batch result');
    expect(spansNamed(WAIT)[0].status).toEqual({ code: 2 });
  });

  it('records no wait for an answer from the cache', async () => {
    const { ask } = await startApp([TracedResolver]);
    await ask('{ traced(mode: "cached") }');
    await ask('{ traced(mode: "cached") }');
    expect(spansNamed(WAIT)).toHaveLength(1);
  });

  it('records the batch in the trace of a recorded request', async () => {
    const { ask } = await startApp([TracedResolver]);
    isRecorded = false;
    const answers = [ask('{ traced(mode: "a") }')];
    await sleep(40);
    isRecorded = true;
    answers.push(ask('{ traced(mode: "b") }'));
    await sleep(40);
    isRecorded = false;
    await Promise.all(answers);

    const [wait, ...otherWaits] = spansNamed(WAIT);
    const [batch] = spansNamed(BATCH);
    expect(otherWaits).toEqual([]);
    expect(batch.parentSpanContext?.spanId).toBe(idOf(wait));
    expect(batch.links).toEqual([]);
    expect(batch.attributes['scaleql.batch.request_count']).toBe(2);
  });

  it('records nothing when no request is recorded', async () => {
    const { ask } = await startApp([TracedResolver]);
    isRecorded = false;
    expect(await ask('{ traced(mode: "a") }')).toEqual(['a']);
    expect(exporter.getFinishedSpans()).toEqual([]);
  });

  it('limits the links of a big batch', async () => {
    const { ask } = await startApp([TracedResolver]);
    const fields = Array.from(
      { length: 150 },
      (_, index) => `f${index}: traced(mode: "${index}")`,
    );
    await ask(`{ ${fields.join(' ')} }`);
    const [batch] = spansNamed(BATCH);
    expect(batch.attributes['scaleql.batch.request_count']).toBe(150);
    expect(batch.links).toHaveLength(100);
  });

  it('adds nothing to the requests in an app that never starts it', async () => {
    trace.disable();
    const { app, ask } = await startApp([TracedResolver]);
    const transport = app.get(Transport, { strict: false });
    const encode = transport.encodeRequest.bind(transport);
    let sent: object = {};
    transport.encodeRequest = (queue, request) => {
      sent = request;
      return encode(queue, request);
    };
    expect(await ask('{ traced(mode: "a") }')).toEqual(['a']);
    expect(sent).toMatchObject({ trace: undefined });
  });
});

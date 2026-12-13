export type OpenTelemetry = typeof import('@opentelemetry/api');

/** Returns undefined in an app that doesn't use it. */
export async function loadOpenTelemetry(): Promise<OpenTelemetry | undefined> {
  try {
    return await import('@opentelemetry/api');
  } catch {
    return undefined;
  }
}

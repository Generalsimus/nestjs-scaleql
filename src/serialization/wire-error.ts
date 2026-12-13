import { HttpException } from '@nestjs/common';

/** An error in a form that can be sent through Redis. */
export interface WireError {
  name: string;
  message: string;
  /** Set for NestJS exceptions such as NotFoundException. */
  http?: { status: number; response: string | object };
  /** Set for GraphQLError, e.g. `{ code: 'NOT_FOUND' }`. */
  extensions?: unknown;
}

/** Details can hold things that can't be sent. Without them it always can. */
export function toWireError(
  error: Error,
  { withDetails = true } = {},
): WireError {
  const wire: WireError = {
    name: String(error.name),
    message: String(error.message),
  };
  if (error instanceof HttpException) {
    wire.http = {
      status: error.getStatus(),
      response: withDetails ? error.getResponse() : wire.message,
    };
  }
  if (withDetails && 'extensions' in error) wire.extensions = error.extensions;
  return wire;
}

export function fromWireError(wire: WireError): Error {
  const error = wire.http
    ? new HttpException(wire.http.response, wire.http.status)
    : new Error(wire.message);
  error.name = wire.name;
  error.message = wire.message;
  if (wire.extensions) Object.assign(error, { extensions: wire.extensions });
  return error;
}

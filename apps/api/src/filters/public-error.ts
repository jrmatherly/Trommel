import { STATUS_CODES } from 'node:http';
import { HttpException } from '@nestjs/common';
import { getRequestId } from '@ever-jobs/common';

export interface PublicError {
  status: number;
  error: string;
  detail: string;
}

/**
 * What a caller may see for an error that is not an `HttpException` (those
 * keep their own response, so this returns `undefined`). Only a 4xx flagged
 * `expose` (body-parser's oversize and malformed-JSON errors) keeps its
 * status, and even then only Node's status text is sent.
 */
export function publicErrorFor(exception: unknown): PublicError | undefined {
  if (exception instanceof HttpException) return undefined;
  const { expose, status } = (exception ?? {}) as { expose?: unknown; status?: unknown };
  if (expose === true && typeof status === 'number' && status >= 400 && status <= 499) {
    const text = STATUS_CODES[status] ?? 'Bad Request';
    return { status, error: text, detail: text };
  }
  return { status: 500, error: 'Internal Server Error', detail: 'An unexpected error occurred' };
}

/** The message safe to send in a stream error line: an `HttpException`'s own, else a reference to the log. */
export function publicMessage(err: unknown, requestId: string | undefined = getRequestId()): string {
  if (err instanceof HttpException) return err.message;
  return requestId ? `Internal error (request ${requestId})` : 'Internal error';
}

import 'reflect-metadata';
import { HttpException, Logger } from '@nestjs/common';
import { lastValueFrom, throwError } from 'rxjs';
import { LoggingInterceptor } from '../logging.interceptor';

// A caller's mistake or a caller who left (Spec 10011's 499) is not a server fault.
describe('LoggingInterceptor error log level', () => {
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', url: '/api/jobs/search' }),
      getResponse: () => ({ setHeader: jest.fn() }),
    }),
  } as never;

  async function logOf(err: Error) {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await lastValueFrom(new LoggingInterceptor().intercept(context, { handle: () => throwError(() => err) })).catch(() => undefined);
    const out = { warn: warn.mock.calls.length, error: error.mock.calls.length };
    warn.mockRestore();
    error.mockRestore();
    return out;
  }

  it.each([400, 404, 499])('logs a %i at warn', async (status) => {
    expect(await logOf(new HttpException('x', status))).toEqual({ warn: 1, error: 0 });
  });

  it('logs a 5xx HttpException and any other error at error level', async () => {
    expect(await logOf(new HttpException('x', 503))).toEqual({ warn: 0, error: 1 });
    expect(await logOf(new Error('boom'))).toEqual({ warn: 0, error: 1 });
  });
});

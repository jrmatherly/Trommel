import type { Response } from 'express';

const signals = new WeakMap<Response, AbortSignal>();

/**
 * Aborted when the client leaves before `res` finishes (Spec 10011 §5.5). On
 * Node 26 `req` emits `close` once its body is read, also when the client
 * stays, so only an unfinished `res` close counts. One listener per response,
 * however many searches a GraphQL operation runs on it.
 */
export function disconnectSignal(res: Response | undefined): AbortSignal {
  if (!res?.once) return new AbortController().signal;
  let signal = signals.get(res);
  if (!signal) {
    const ctl = new AbortController();
    res.once('close', () => {
      if (!res.writableFinished) ctl.abort();
    });
    signal = ctl.signal;
    signals.set(res, signal);
  }
  return signal;
}

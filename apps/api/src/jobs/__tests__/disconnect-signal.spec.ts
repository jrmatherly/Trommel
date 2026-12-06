import { EventEmitter } from 'events';
import type { Response } from 'express';
import { disconnectSignal } from '../disconnect-signal';

// Spec 10011 §5.5, §5.6: one listener per response, however many searches share it.
describe('disconnectSignal', () => {
  const makeRes = () => Object.assign(new EventEmitter(), { writableFinished: false }) as unknown as Response;

  it('gives every search on one response the same signal and adds one close listener', () => {
    const res = makeRes();
    const signals = Array.from({ length: 50 }, () => disconnectSignal(res));
    expect(new Set(signals).size).toBe(1);
    expect(res.listenerCount('close')).toBe(1);
  });

  it('aborts on an unfinished close only', () => {
    const gone = makeRes();
    const signal = disconnectSignal(gone);
    gone.emit('close');
    expect(signal.aborted).toBe(true);

    const done = makeRes();
    const kept = disconnectSignal(done);
    (done as unknown as { writableFinished: boolean }).writableFinished = true;
    done.emit('close');
    expect(kept.aborted).toBe(false);
  });

  it('gives a never-aborted signal without a response', () => {
    expect(disconnectSignal(undefined).aborted).toBe(false);
  });
});

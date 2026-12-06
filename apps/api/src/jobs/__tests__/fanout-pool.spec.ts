import { getEventListeners } from 'node:events';

import { FanoutPool } from '../fanout-pool';

/** Spec 10008 §5.3 (T8) — the pool's counts under paging and late events. */
describe('FanoutPool', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const pool = (over: Partial<ConstructorParameters<typeof FanoutPool>[0]> = {}) => {
    const onPark = jest.fn();
    const p = new FanoutPool({ concurrency: 1, maxStarted: 4, parkAfterMs: 250, onPark, ...over });
    return { p, onPark };
  };

  it('a source that pages through a paced bucket parks and unparks once per page, and the bounds hold', () => {
    const { p, onPark } = pool();
    const run = p.start();
    const w = run.queueWatcher!;
    for (let page = 0; page < 5; page++) {
      w.queued();
      jest.advanceTimersByTime(300);
      // Parked: it no longer counts against concurrency 1.
      expect(p.canStart(true)).toBe(true);
      w.granted(true);
      // Unparked: working again, the pool is full.
      expect(p.canStart(true)).toBe(false);
      w.released();
    }
    expect(onPark).toHaveBeenCalledTimes(5);
    run.finish();
    expect(p.canStart(true)).toBe(true);
    expect(p.summary()).toContain('parked 1 scrape(s) (most at once 1, most started at once 1');
  });

  it('an event after the scrape finished changes no count and arms no timer', () => {
    const { p, onPark } = pool();
    // A parks, B starts in its place, then A finishes while parked.
    const a = p.start();
    a.queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    const b = p.start();
    a.finish();
    // Late events for A: a grant that would unpark it again, and a new wait.
    a.queueWatcher!.granted(true);
    a.queueWatcher!.released();
    a.queueWatcher!.queued();
    jest.advanceTimersByTime(1000);
    expect(onPark).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    // B works, so concurrency 1 is full; once B finishes nothing is live.
    expect(p.canStart(true)).toBe(false);
    b.finish();
    expect(p.canStart(true)).toBe(true);
  });

  it('a disconnect does not abort a scrape that an earlier abort just granted a slot', () => {
    const caller = new AbortController();
    const { p } = pool({ concurrency: 1, maxStarted: 4, signal: caller.signal });
    const abortB = jest.fn();
    // Aborting A drops it from the host queue, and the limiter grants B in the same call.
    const a = p.start(() => b.queueWatcher!.granted(true));
    const b = p.start(abortB);
    a.queueWatcher!.queued();
    b.queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    caller.abort();
    expect(abortB).not.toHaveBeenCalled();
  });

  it('a disconnect aborts the parked scrapes and any that parks later, not the working ones', () => {
    const caller = new AbortController();
    const { p, onPark } = pool({ concurrency: 2, signal: caller.signal });
    const aborts = [jest.fn(), jest.fn(), jest.fn()];
    const runs = aborts.map((abort) => p.start(abort));
    runs[0].queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    expect(onPark).toHaveBeenCalledTimes(1);

    caller.abort();
    runs[1].queueWatcher!.granted(false);
    runs[1].queueWatcher!.released();
    runs[1].finish();
    expect(aborts[0]).toHaveBeenCalledTimes(1);
    expect(aborts[1]).not.toHaveBeenCalled();

    // Parks after the disconnect: aborted at once, and it starts nothing.
    runs[2].queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    expect(aborts[2]).toHaveBeenCalledTimes(1);
    expect(onPark).toHaveBeenCalledTimes(1);
  });

  it('an abort aborts the parked scrapes at once, with no other pool event (Spec 10011 T1)', () => {
    const caller = new AbortController();
    const { p } = pool({ concurrency: 1, signal: caller.signal });
    const aborts = [jest.fn(), jest.fn()];
    const runs = aborts.map((abort) => p.start(abort));
    for (const run of runs) run.queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    caller.abort();
    expect(aborts[0]).toHaveBeenCalledTimes(1);
    expect(aborts[1]).toHaveBeenCalledTimes(1);
  });

  it('after close(), an abort changes nothing and no listener is left (Spec 10011 T2)', () => {
    const caller = new AbortController();
    const { p } = pool({ signal: caller.signal });
    const abort = jest.fn();
    const run = p.start(abort);
    run.queueWatcher!.queued();
    jest.advanceTimersByTime(300);
    p.close();
    expect(getEventListeners(caller.signal, 'abort')).toHaveLength(0);
    caller.abort();
    expect(abort).not.toHaveBeenCalled();
  });
});

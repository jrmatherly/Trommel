import { AsyncResource } from 'node:async_hooks';
import type { HostQueueWatcher } from '@ever-jobs/common';

export interface FanoutPoolOptions {
  concurrency: number;
  /** Most scrapes started and not finished. */
  maxStarted: number;
  /** A scrape that has only waited this long, with no slot held, is parked; `0` = never. */
  parkAfterMs: number;
  /** Called when a scrape parks, so the fan-out can start another source. */
  onPark: () => void;
  /** Aborted when the caller goes: the pool reacts at once, and at every park, unpark and finish. */
  signal?: AbortSignal;
}

/** One started scrape: the watcher to put in its scrape context, and `finish` to call once it settles. */
export interface FanoutScrape {
  queueWatcher?: HostQueueWatcher;
  finish: () => void;
}

/**
 * Spec 10008 §5.3 — the fan-out's counts and its one start rule. A scrape is
 * parked once it has had a request waiting and none holding a slot for
 * `parkAfterMs`; parked scrapes do not count against `concurrency`.
 *
 * Kept at module level: the watcher rides in the scrape context, which async
 * resources created during the scrape can keep alive, so it must not close
 * over the search that started it.
 */
export class FanoutPool {
  private started = 0;
  private finished = 0;
  private parked = 0;
  private parkedScrapes = 0;
  private peakParked = 0;
  private peakStarted = 0;
  private capStopped = false;
  private cancelled = false;
  /** The abort of each scrape parked now. */
  private readonly parkedAborts = new Set<() => void>();

  private readonly options: FanoutPoolOptions;

  constructor(options: FanoutPoolOptions) {
    // The park timer is armed inside the waiting scrape's context. Bound here, the
    // sources a park starts run in the search's context, not nested in that scrape
    // (which would share its proxy pin and its abort signal).
    this.options = { ...options, onPark: AsyncResource.bind(options.onPark) };
    options.signal?.addEventListener('abort', this.poll, { once: true });
  }

  /** Drops the abort listener; call once the fan-out has joined. */
  close(): void {
    this.options.signal?.removeEventListener('abort', this.poll);
  }

  /** May a source start now? `hasMore`: the cursor has sources left. */
  canStart(hasMore: boolean): boolean {
    const live = this.started - this.finished;
    if (!hasMore || live - this.parked >= this.options.concurrency) return false;
    if (live < this.options.maxStarted) return true;
    this.capStopped = true;
    return false;
  }

  /**
   * Reads the signal. On the first disconnect it sees, every parked scrape is
   * aborted; working ones run to their end. A scrape that parks later is
   * aborted when it parks.
   */
  private readonly poll = (): void => {
    if (this.cancelled || !this.options.signal?.aborted) return;
    this.cancelled = true;
    // An abort can let the limiter grant another parked scrape at once, which is then working.
    for (const abort of [...this.parkedAborts]) if (this.parkedAborts.has(abort)) abort();
  };

  /** `abort` stops the scrape when the caller disconnects while it is parked. */
  start(onCancel?: () => void): FanoutScrape {
    this.started++;
    this.peakStarted = Math.max(this.peakStarted, this.started - this.finished);
    // Cleared at `finish`: a late event, or a watcher kept alive past the scrape, reaches nothing.
    let pool: FanoutPool | undefined = this;
    // Cleared at `finish` too: it closes over the search that started the scrape.
    let abort = onCancel;
    let waiting = 0;
    let held = 0;
    let isParked = false;
    let everParked = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const park = (): void => {
      timer = undefined;
      if (!pool) return;
      isParked = true;
      pool.parked++;
      if (!everParked) pool.parkedScrapes++;
      everParked = true;
      pool.peakParked = Math.max(pool.peakParked, pool.parked);
      pool.poll();
      if (pool.cancelled) {
        abort?.();
        return;
      }
      if (abort) pool.parkedAborts.add(abort);
      pool.options.onPark();
    };
    const event = (dWaiting: number, dHeld: number): void => {
      if (!pool) return;
      waiting += dWaiting;
      held += dHeld;
      if (waiting > 0 && held === 0) {
        if (!isParked && timer === undefined) timer = setTimeout(park, pool.options.parkAfterMs);
        return;
      }
      clearTimeout(timer);
      timer = undefined;
      if (isParked) {
        isParked = false;
        pool.parked--;
        if (abort) pool.parkedAborts.delete(abort);
        pool.poll();
      }
    };
    const finish = (): void => {
      if (!pool) return;
      clearTimeout(timer);
      if (isParked) pool.parked--;
      if (abort) pool.parkedAborts.delete(abort);
      pool.finished++;
      pool.poll();
      pool = undefined;
      abort = undefined;
    };
    if (this.options.parkAfterMs === 0) return { finish };
    return {
      queueWatcher: {
        queued: () => event(1, 0),
        granted: (wasQueued) => event(wasQueued ? -1 : 0, 1),
        dropped: () => event(-1, 0),
        released: () => event(0, -1),
      },
      finish,
    };
  }

  /** The end-of-search line, or `undefined` when nothing parked. */
  summary(): string | undefined {
    if (this.parkedScrapes === 0) return undefined;
    return (
      `Fan-out parked ${this.parkedScrapes} scrape(s) (most at once ${this.peakParked}, ` +
      `most started at once ${this.peakStarted}` +
      (this.capStopped ? `; the cap of ${this.options.maxStarted} live scrapes stopped a start` : '') +
      ')'
    );
  }
}

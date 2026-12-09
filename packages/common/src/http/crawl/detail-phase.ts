import { ScrapeDiagnostics, classifyScrapeError, refusalFromScrapeError } from '@ever-jobs/models';
import type { HttpClient } from '../http-client';
import { detailTimeBudgetMs } from './scrape-context';

/** A search job and the key its detail is cached under. */
export interface DetailPhaseTarget {
  job: { datePosted?: unknown };
  key: string;
}

/** A detail phase's clock and its time-budget signal; each plugin exports its own so tests can replace both. */
export interface DetailPhaseRuntime {
  now: () => number;
  budgetSignal: (ms: number) => AbortSignal;
}

/** Spec 10048 — what a plugin passes to `runDetailPhase`; §4 of the spec describes each field. */
export interface DetailPhaseOptions<T extends DetailPhaseTarget, D> {
  /** The log line's first word: `<label> details: …`. */
  label: string;
  logger: { log(message: string): void };
  client: Pick<HttpClient, 'get'>;
  targets: T[];
  /** The job page; `undefined` leaves the target out of the cache pass and the fetches. */
  urlOf: (target: T) => string | undefined;
  cache: { get(key: string): D | undefined; set(key: string, detail: D): void };
  /** `null` for a page without a detail. */
  parse: (html: string) => D | null;
  /** Read only for a page `parse` refused. */
  looksLikeChallenge: (html: string) => boolean;
  apply: (job: T['job'], detail: D) => void;
  /** Pages one scrape may fetch; called once, after the cache pass, and only when `fetchAllowed`. */
  budget: () => number;
  /** `false` serves cached details only. Default `true`. */
  fetchAllowed?: boolean;
  maxTimeMs: number;
  /** Default `newest-first`. */
  order?: 'newest-first' | 'as-given';
  /** The scrape's abort signal, `getScrapeContext()?.signal` read through the plugin's own import. */
  signal: AbortSignal | undefined;
  runtime: DetailPhaseRuntime;
}

/** Newest `job.datePosted` first; ties keep board order; undated jobs last, in board order. */
export function newestFirst<T extends DetailPhaseTarget>(targets: T[]): T[] {
  const postedAt = (target: T): number => {
    const ms = Date.parse(String(target.job.datePosted ?? ''));
    return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
  };
  return targets
    .map((target) => ({ target, at: postedAt(target) }))
    .sort((a, b) => (a.at === b.at ? 0 : b.at - a.at))
    .map(({ target }) => target);
}

/** The HTTP status of a failed request, from axios' response or its message. */
export function statusOf(err: unknown): number | undefined {
  const status = (err as { response?: { status?: unknown } })?.response?.status;
  if (typeof status === 'number') return status;
  const match = /status code (\d{3})/.exec((err as Error)?.message ?? '');
  return match ? Number(match[1]) : undefined;
}

/**
 * Spec 10048 — a plugin's job-detail phase: cached details first, at no cost, then
 * sequential fetches of uncached pages until the budget, the time budget, the scrape's
 * abort signal or the host's first refusal ends it. Jobs not reached keep their list
 * data. Returns a diagnostic only when a fetch failed.
 */
export async function runDetailPhase<T extends DetailPhaseTarget, D>(
  options: DetailPhaseOptions<T, D>,
): Promise<ScrapeDiagnostics | undefined> {
  const { client, cache, runtime, signal } = options;
  const uncached: { job: T['job']; key: string; url: string }[] = [];
  let hits = 0;
  for (const target of options.targets) {
    const url = options.urlOf(target);
    if (url === undefined) continue;
    const cached = cache.get(target.key);
    if (cached) {
      hits++;
      options.apply(target.job, cached);
    } else {
      uncached.push({ job: target.job, key: target.key, url });
    }
  }

  const budget = options.fetchAllowed === false ? 0 : options.budget();
  // Spec 10024: `maxTimeMs` at most, and over before the search's deadline.
  const timeBudget = detailTimeBudgetMs(options.maxTimeMs, undefined, runtime.now());
  const deadline = runtime.now() + timeBudget;
  // Cancels a fetch still running when the time budget ends, so a slow page cannot carry the scrape past the fan-out deadline.
  const budgetSignal = runtime.budgetSignal(timeBudget);
  const stopped = (): boolean => budgetSignal.aborted || Boolean(signal?.aborted);
  let fetched = 0;
  let failed = 0;
  let firstFailure: ScrapeDiagnostics | undefined;

  for (const { job, key, url } of options.order === 'as-given' ? uncached : newestFirst(uncached)) {
    if (fetched >= budget || runtime.now() >= deadline || stopped()) break;
    fetched++;
    try {
      const response = await client.get<string>(url, { responseType: 'text', signal: budgetSignal });
      const html = typeof response.data === 'string' ? response.data : '';
      const detail = options.parse(html);
      if (!detail) {
        failed++;
        if (options.looksLikeChallenge(html)) {
          firstFailure ??= new ScrapeDiagnostics('blocked', `${url} answered a challenge page`);
          break;
        }
        // Not `blocked`: the fan-out reads that as a refusal and stops a search's remaining locations.
        firstFailure ??= new ScrapeDiagnostics('unknown', `${url} has no JobPosting description`);
        continue;
      }
      cache.set(key, detail);
      options.apply(job, detail);
    } catch (err) {
      if (stopped()) break;
      const refusal = refusalFromScrapeError(err);
      if (refusal) {
        // The host said stop: the rest of the budget is not spent on it.
        failed++;
        firstFailure ??= refusal;
        break;
      }
      const status = statusOf(err);
      if (status === 404 || status === 410) continue; // the job was taken down after the list was read; keep its list data
      failed++;
      firstFailure ??= classifyScrapeError(err);
    }
  }

  options.logger.log(`${options.label} details: ${hits} cached, ${fetched} fetched, ${failed} failed (window ${timeBudget} ms)`);
  if (!firstFailure) return undefined;
  return new ScrapeDiagnostics(
    firstFailure.reason,
    `${failed} of ${fetched} detail fetches failed: ${firstFailure.detail ?? 'unknown error'}`,
  );
}

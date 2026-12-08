import { Logger } from '@nestjs/common';
import {
  BoundedTtlCache,
  detailTimeBudgetMs,
  extractEmails,
  getScrapeContext,
  htmlToPlainText,
  markdownConverter,
  parseJobPostingLd,
  type HttpClient,
} from '@ever-jobs/common';
import {
  DescriptionFormat,
  JobPostDto,
  ScrapeDiagnostics,
  ScraperInputDto,
  classifyScrapeError,
  refusalFromScrapeError,
} from '@ever-jobs/models';
import {
  WELLFOUND_DETAIL_BUDGET,
  WELLFOUND_DETAIL_CACHE_MAX,
  WELLFOUND_DETAIL_CACHE_TTL_MS,
  WELLFOUND_DETAIL_HTML_MAX,
  WELLFOUND_DETAIL_TIME_BUDGET_MS,
  WELLFOUND_MAX_DETAIL_FETCHES_ENV,
} from './wellfound.constants';
import { looksLikeWellfoundChallenge } from './wellfound.parser';

export interface WellfoundDetail {
  descriptionHtml: string;
  /** Set when the description was cut at `WELLFOUND_DETAIL_HTML_MAX`: the kept text is not the whole posting. */
  truncated?: true;
}

/** A list job, the key its detail is cached under (the listing id), and its job page. */
export interface WellfoundDetailTarget {
  job: JobPostDto;
  key: string;
  url: string;
}

/** The detail phase's clock and its time-budget signal; tests replace both. */
export const wellfoundDetailRuntime: { now: () => number; budgetSignal: (ms: number) => AbortSignal } = {
  now: () => Date.now(),
  budgetSignal: (ms) => AbortSignal.timeout(ms),
};

const logger = new Logger('WellfoundDetail');

const detailCache = new BoundedTtlCache<WellfoundDetail>(WELLFOUND_DETAIL_CACHE_MAX, WELLFOUND_DETAIL_CACHE_TTL_MS, () =>
  wellfoundDetailRuntime.now(),
);

export function resetWellfoundDetailCache(): void {
  detailCache.clear();
}

/**
 * The job page's JSON-LD description; `null` for a page without one (a challenge, a login wall, a
 * blank description). The JSON-LD decides, not challenge phrases, which a real posting may contain.
 */
export function parseWellfoundDetail(html: string): WellfoundDetail | null {
  for (const posting of parseJobPostingLd(html)) {
    const description = posting.description?.trim();
    if (!description) continue;
    if (description.length <= WELLFOUND_DETAIL_HTML_MAX) return { descriptionHtml: description };
    return { descriptionHtml: description.slice(0, WELLFOUND_DETAIL_HTML_MAX), truncated: true };
  }
  return null;
}

/** Job pages one scrape may fetch: the depth's budget, capped by `WELLFOUND_MAX_DETAIL_FETCHES`. */
export function wellfoundDetailBudget(depth: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const budget =
    depth && Object.prototype.hasOwnProperty.call(WELLFOUND_DETAIL_BUDGET, depth)
      ? WELLFOUND_DETAIL_BUDGET[depth as keyof typeof WELLFOUND_DETAIL_BUDGET]
      : WELLFOUND_DETAIL_BUDGET['detail-25'];
  const raw = env[WELLFOUND_MAX_DETAIL_FETCHES_ENV]?.trim();
  if (!raw) return budget;
  if (!/^\d+$/.test(raw)) {
    logger.warn(`${WELLFOUND_MAX_DETAIL_FETCHES_ENV}=${raw} is not a non-negative integer; ignored`);
    return budget;
  }
  return Math.min(budget, Number(raw));
}

function formatDescription(html: string, format: DescriptionFormat | undefined): string | null {
  if (format === DescriptionFormat.HTML) return html;
  if (format === DescriptionFormat.PLAIN) return htmlToPlainText(html) || null;
  return markdownConverter(html) || htmlToPlainText(html) || null;
}

function applyDetail(job: JobPostDto, detail: WellfoundDetail, format: DescriptionFormat | undefined): void {
  const description = formatDescription(detail.descriptionHtml, format);
  if (!description) return;
  job.description = description;
  job.descriptionComplete = !detail.truncated;
  job.emails = extractEmails(description);
}

/** Newest `datePosted` first; ties keep board order; undated jobs last, in board order. */
function newestFirst(targets: WellfoundDetailTarget[]): WellfoundDetailTarget[] {
  const postedAt = (target: WellfoundDetailTarget): number => {
    const ms = Date.parse(String(target.job.datePosted ?? ''));
    return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
  };
  return targets
    .map((target) => ({ target, at: postedAt(target) }))
    .sort((a, b) => (a.at === b.at ? 0 : b.at - a.at))
    .map(({ target }) => target);
}

/** The HTTP status of a failed request, from axios' response or its message. */
function statusOf(err: unknown): number | undefined {
  const status = (err as { response?: { status?: unknown } })?.response?.status;
  if (typeof status === 'number') return status;
  const match = /status code (\d{3})/.exec((err as Error)?.message ?? '');
  return match ? Number(match[1]) : undefined;
}

/**
 * Give each list job its page's full description (Spec 10019 §4.2): cached
 * details first, at no cost, then sequential fetches of uncached pages, newest
 * first, until the budget, the time budget, the scrape's abort signal or the
 * host's first refusal ends it. Jobs not reached keep their list data. Returns
 * a diagnostic only when a fetch failed.
 */
export async function enrichWellfoundJobs(
  client: Pick<HttpClient, 'get'>,
  targets: WellfoundDetailTarget[],
  input: ScraperInputDto,
  fetchAllowed = true,
): Promise<ScrapeDiagnostics | undefined> {
  const format = input.descriptionFormat;
  const uncached: WellfoundDetailTarget[] = [];
  let hits = 0;
  for (const target of targets) {
    const cached = detailCache.get(target.key);
    if (cached) {
      hits++;
      applyDetail(target.job, cached, format);
    } else {
      uncached.push(target);
    }
  }

  const budget = fetchAllowed ? wellfoundDetailBudget(input.descriptionDepth) : 0;
  // Spec 10024: 45 s at most, and over before the search's deadline.
  const timeBudget = detailTimeBudgetMs(WELLFOUND_DETAIL_TIME_BUDGET_MS, undefined, wellfoundDetailRuntime.now());
  const deadline = wellfoundDetailRuntime.now() + timeBudget;
  const signal = getScrapeContext()?.signal;
  // Cancels a fetch still running when the time budget ends, so a slow page cannot carry the scrape past the fan-out deadline.
  const budgetSignal = wellfoundDetailRuntime.budgetSignal(timeBudget);
  const stopped = (): boolean => budgetSignal.aborted || Boolean(signal?.aborted);
  let fetched = 0;
  let failed = 0;
  let firstFailure: ScrapeDiagnostics | undefined;

  for (const { job, key, url } of newestFirst(uncached)) {
    if (fetched >= budget || wellfoundDetailRuntime.now() >= deadline || stopped()) break;
    fetched++;
    try {
      const response = await client.get<string>(url, { responseType: 'text', signal: budgetSignal });
      const html = typeof response.data === 'string' ? response.data : '';
      const detail = parseWellfoundDetail(html);
      if (!detail) {
        failed++;
        if (looksLikeWellfoundChallenge(html)) {
          firstFailure ??= new ScrapeDiagnostics('blocked', `${url} answered a challenge page`);
          break;
        }
        // Not `blocked`: the fan-out reads that as a refusal and stops a search's remaining locations.
        firstFailure ??= new ScrapeDiagnostics('unknown', `${url} has no JobPosting description`);
        continue;
      }
      detailCache.set(key, detail);
      applyDetail(job, detail, format);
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

  logger.log(`Wellfound details: ${hits} cached, ${fetched} fetched, ${failed} failed (window ${timeBudget} ms)`);
  if (!firstFailure) return undefined;
  return new ScrapeDiagnostics(
    firstFailure.reason,
    `${failed} of ${fetched} detail fetches failed: ${firstFailure.detail ?? 'unknown error'}`,
  );
}

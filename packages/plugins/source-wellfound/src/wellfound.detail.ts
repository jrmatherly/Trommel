import { Logger } from '@nestjs/common';
import {
  BoundedTtlCache,
  extractEmails,
  getScrapeContext,
  htmlToPlainText,
  markdownConverter,
  parseJobPostingLd,
  runDetailPhase,
  type HttpClient,
} from '@ever-jobs/common';
import { DescriptionFormat, JobPostDto, ScrapeDiagnostics, ScraperInputDto } from '@ever-jobs/models';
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

/**
 * Give each list job its page's full description (Spec 10019 §4.2): cached
 * details first, at no cost, then sequential fetches of uncached pages, newest
 * first, until the budget, the time budget, the scrape's abort signal or the
 * host's first refusal ends it. Jobs not reached keep their list data. Returns
 * a diagnostic only when a fetch failed. The loop is `runDetailPhase` (Spec 10048).
 */
export async function enrichWellfoundJobs(
  client: Pick<HttpClient, 'get'>,
  targets: WellfoundDetailTarget[],
  input: ScraperInputDto,
  fetchAllowed = true,
): Promise<ScrapeDiagnostics | undefined> {
  const format = input.descriptionFormat;
  return runDetailPhase({
    label: 'Wellfound',
    logger,
    client,
    targets,
    urlOf: (target) => target.url,
    cache: detailCache,
    parse: parseWellfoundDetail,
    looksLikeChallenge: looksLikeWellfoundChallenge,
    apply: (job, detail) => applyDetail(job, detail, format),
    budget: () => wellfoundDetailBudget(input.descriptionDepth),
    fetchAllowed,
    maxTimeMs: WELLFOUND_DETAIL_TIME_BUDGET_MS,
    signal: getScrapeContext()?.signal,
    runtime: wellfoundDetailRuntime,
  });
}

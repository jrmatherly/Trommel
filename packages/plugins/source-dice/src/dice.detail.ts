import { Logger } from '@nestjs/common';
import {
  BoundedTtlCache,
  detailTimeBudgetMs,
  extractEmails,
  getScrapeContext,
  htmlToPlainText,
  markdownConverter,
  parseJobPostingLd,
  toExpiresAt,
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
  DICE_DETAIL_BUDGET,
  DICE_DETAIL_CACHE_MAX,
  DICE_DETAIL_CACHE_TTL_MS,
  DICE_DETAIL_HTML_MAX,
  DICE_DETAIL_TIME_BUDGET_MS,
  DICE_MAX_DETAIL_FETCHES_ENV,
  DICE_SEND_EXPIRES_AT_ENV,
} from './dice.constants';

export interface DiceDetail {
  descriptionHtml: string;
  /** Set when the description was cut at `DICE_DETAIL_HTML_MAX`: the kept text is not the whole posting. */
  truncated?: true;
  /** The page's `validThrough` through `toExpiresAt`; kept whatever `DICE_SEND_EXPIRES_AT` says, so a cache hit has it (Spec 10029). */
  expiresAt?: string;
}

/** A search job and the key its detail is cached under (`guid`, else the page URL). */
export interface DiceDetailTarget {
  job: JobPostDto;
  key: string;
}

/** The detail phase's clock and its time-budget signal; tests replace both. */
export const diceDetailRuntime: { now: () => number; budgetSignal: (ms: number) => AbortSignal } = {
  now: () => Date.now(),
  budgetSignal: (ms) => AbortSignal.timeout(ms),
};

const logger = new Logger('DiceDetail');

/** Bad setting values already reported: each warns once per process, not on every scrape (Spec 10037). */
const warnedSettings = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warnedSettings.has(key)) return;
  warnedSettings.add(key);
  logger.warn(message);
}

const detailCache = new BoundedTtlCache<DiceDetail>(DICE_DETAIL_CACHE_MAX, DICE_DETAIL_CACHE_TTL_MS, () =>
  diceDetailRuntime.now(),
);

export function resetDiceDetailCache(): void {
  detailCache.clear();
}

/** The job page's JSON-LD description; `null` for a page without one (a challenge, a login wall, a blank description). */
export function parseDiceDetail(html: string): DiceDetail | null {
  for (const posting of parseJobPostingLd(html)) {
    const description = posting.description?.trim();
    if (!description) continue;
    const expiresAt = toExpiresAt(posting.validThrough);
    const expiry = expiresAt ? { expiresAt } : {};
    if (description.length <= DICE_DETAIL_HTML_MAX) return { descriptionHtml: description, ...expiry };
    return { descriptionHtml: description.slice(0, DICE_DETAIL_HTML_MAX), truncated: true, ...expiry };
  }
  return null;
}

// Not `/cdn-cgi/challenge-platform/`: Cloudflare loads that script on ordinary pages too.
const CHALLENGE_RE = /_cf_chl_opt|<title>\s*(?:just a moment|attention required)/i;

/**
 * Whether a page that did not parse is a bot challenge (Cloudflare's markers). It only labels a
 * page `parseDiceDetail` already refused; the JSON-LD decides whether there is a detail.
 */
export function looksLikeDiceChallenge(html: string): boolean {
  return CHALLENGE_RE.test(html);
}

/** Job pages one scrape may fetch: the depth's budget, capped by `DICE_MAX_DETAIL_FETCHES`. */
export function diceDetailBudget(depth: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const budget =
    depth && Object.prototype.hasOwnProperty.call(DICE_DETAIL_BUDGET, depth)
      ? DICE_DETAIL_BUDGET[depth as keyof typeof DICE_DETAIL_BUDGET]
      : DICE_DETAIL_BUDGET['detail-25'];
  const raw = env[DICE_MAX_DETAIL_FETCHES_ENV]?.trim();
  if (!raw) return budget;
  if (!/^\d+$/.test(raw)) {
    warnOnce(`${DICE_MAX_DETAIL_FETCHES_ENV}=${raw}`, `${DICE_MAX_DETAIL_FETCHES_ENV}=${raw} is not a non-negative integer; ignored`);
    return budget;
  }
  return Math.min(budget, Number(raw));
}

/** Whether `DICE_SEND_EXPIRES_AT` is `true`; unset, empty or `false` is off, anything else is off with a warning. */
export function diceSendExpiresAt(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env[DICE_SEND_EXPIRES_AT_ENV]?.trim().toLowerCase();
  if (!raw || raw === 'false') return false;
  if (raw === 'true') return true;
  warnOnce(`${DICE_SEND_EXPIRES_AT_ENV}=${raw}`, `${DICE_SEND_EXPIRES_AT_ENV}=${raw} is not true or false; read as false`);
  return false;
}

function formatDescription(html: string, format: DescriptionFormat | undefined): string | null {
  if (format === DescriptionFormat.HTML) return html;
  if (format === DescriptionFormat.PLAIN) return htmlToPlainText(html) || null;
  return markdownConverter(html) || htmlToPlainText(html) || null;
}

function applyDetail(
  job: JobPostDto,
  detail: DiceDetail,
  format: DescriptionFormat | undefined,
  sendExpiresAt: boolean,
): void {
  if (sendExpiresAt && detail.expiresAt) job.expiresAt = detail.expiresAt;
  const description = formatDescription(detail.descriptionHtml, format);
  if (!description) return;
  job.description = description;
  job.descriptionComplete = !detail.truncated;
  job.emails = extractEmails(description);
}

/** Newest `datePosted` first; ties keep board order; undated jobs last, in board order. */
function newestFirst(targets: DiceDetailTarget[]): DiceDetailTarget[] {
  const postedAt = (target: DiceDetailTarget): number => {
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
 * Replace each job's search summary with its page's full description (Spec 10018 §4.2):
 * cached details first, at no cost, then sequential fetches of uncached pages, newest
 * first, until the budget, the time budget, the scrape's abort signal or the host's
 * first refusal ends it. Jobs not reached keep their list data. Returns a diagnostic
 * only when a fetch failed.
 */
export async function enrichDiceJobs(
  client: Pick<HttpClient, 'get'>,
  targets: DiceDetailTarget[],
  input: ScraperInputDto,
): Promise<ScrapeDiagnostics | undefined> {
  const format = input.descriptionFormat;
  const sendExpiresAt = diceSendExpiresAt();
  const uncached: DiceDetailTarget[] = [];
  let hits = 0;
  for (const target of targets) {
    if (!target.job.jobUrl) continue;
    const cached = detailCache.get(target.key);
    if (cached) {
      hits++;
      applyDetail(target.job, cached, format, sendExpiresAt);
    } else {
      uncached.push(target);
    }
  }

  const budget = diceDetailBudget(input.descriptionDepth);
  // Spec 10024: 45 s at most, and over before the search's deadline.
  const timeBudget = detailTimeBudgetMs(DICE_DETAIL_TIME_BUDGET_MS, undefined, diceDetailRuntime.now());
  const deadline = diceDetailRuntime.now() + timeBudget;
  const signal = getScrapeContext()?.signal;
  // Cancels a fetch still running when the time budget ends, so a slow page cannot carry the scrape past the fan-out deadline.
  const budgetSignal = diceDetailRuntime.budgetSignal(timeBudget);
  const stopped = (): boolean => budgetSignal.aborted || Boolean(signal?.aborted);
  let fetched = 0;
  let failed = 0;
  let firstFailure: ScrapeDiagnostics | undefined;

  for (const { job, key } of newestFirst(uncached)) {
    if (fetched >= budget || diceDetailRuntime.now() >= deadline || stopped()) break;
    fetched++;
    try {
      const response = await client.get<string>(job.jobUrl, { responseType: 'text', signal: budgetSignal });
      const html = typeof response.data === 'string' ? response.data : '';
      const detail = parseDiceDetail(html);
      if (!detail) {
        failed++;
        if (looksLikeDiceChallenge(html)) {
          firstFailure ??= new ScrapeDiagnostics('blocked', `${job.jobUrl} answered a challenge page`);
          break;
        }
        // Not `blocked`: the fan-out reads that as a refusal and stops a search's remaining locations.
        firstFailure ??= new ScrapeDiagnostics('unknown', `${job.jobUrl} has no JobPosting description`);
        continue;
      }
      detailCache.set(key, detail);
      applyDetail(job, detail, format, sendExpiresAt);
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
      if (status === 404 || status === 410) continue; // the job was taken down after the search; keep its summary
      failed++;
      firstFailure ??= classifyScrapeError(err);
    }
  }

  logger.log(`Dice details: ${hits} cached, ${fetched} fetched, ${failed} failed (window ${timeBudget} ms)`);
  if (!firstFailure) return undefined;
  return new ScrapeDiagnostics(
    firstFailure.reason,
    `${failed} of ${fetched} detail fetches failed: ${firstFailure.detail ?? 'unknown error'}`,
  );
}

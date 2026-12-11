import { Logger } from '@nestjs/common';
import {
  BoundedTtlCache,
  extractEmails,
  getScrapeContext,
  htmlToPlainText,
  markdownConverter,
  parseJobPostingLd,
  runDetailPhase,
  toExpiresAt,
  type HttpClient,
} from '@ever-jobs/common';
import { DescriptionFormat, JobPostDto, ScrapeDiagnostics, ScraperInputDto } from '@ever-jobs/models';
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

/** Whether to send Dice's `expiresAt`: on unless `DICE_SEND_EXPIRES_AT` is `false`; any other value is on with a warning. */
export function diceSendExpiresAt(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env[DICE_SEND_EXPIRES_AT_ENV]?.trim().toLowerCase();
  // Spec 10064: on by default (Assay keeps a stored expiry, Q-160); only `false` turns it off.
  if (raw === 'false') return false;
  if (!raw || raw === 'true') return true;
  warnOnce(`${DICE_SEND_EXPIRES_AT_ENV}=${raw}`, `${DICE_SEND_EXPIRES_AT_ENV}=${raw} is not true or false; read as true`);
  return true;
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

/**
 * Replace each job's search summary with its page's full description (Spec 10018 §4.2):
 * cached details first, at no cost, then sequential fetches of uncached pages, newest
 * first, until the budget, the time budget, the scrape's abort signal or the host's
 * first refusal ends it. Jobs not reached keep their list data. Returns a diagnostic
 * only when a fetch failed. The loop is `runDetailPhase` (Spec 10048).
 */
export async function enrichDiceJobs(
  client: Pick<HttpClient, 'get'>,
  targets: DiceDetailTarget[],
  input: ScraperInputDto,
): Promise<ScrapeDiagnostics | undefined> {
  const format = input.descriptionFormat;
  const sendExpiresAt = diceSendExpiresAt();
  return runDetailPhase({
    label: 'Dice',
    logger,
    client,
    targets,
    urlOf: (target) => target.job.jobUrl || undefined,
    cache: detailCache,
    parse: parseDiceDetail,
    looksLikeChallenge: looksLikeDiceChallenge,
    apply: (job, detail) => applyDetail(job, detail, format, sendExpiresAt),
    budget: () => diceDetailBudget(input.descriptionDepth),
    maxTimeMs: DICE_DETAIL_TIME_BUDGET_MS,
    signal: getScrapeContext()?.signal,
    runtime: diceDetailRuntime,
  });
}

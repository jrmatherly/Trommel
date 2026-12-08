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
  SIMPLIFYJOBS_DETAIL_BUDGET,
  SIMPLIFYJOBS_DETAIL_CACHE_MAX,
  SIMPLIFYJOBS_DETAIL_CACHE_TTL_MS,
  SIMPLIFYJOBS_DETAIL_HTML_MAX,
  SIMPLIFYJOBS_DETAIL_TIME_BUDGET_MS,
  SIMPLIFYJOBS_ENV,
  SIMPLIFYJOBS_JOB_PAGE_BASE,
  SIMPLIFYJOBS_MIN_SKILLS,
  SIMPLIFYJOBS_SKILL_MAX_CHARS,
} from './simplifyjobs.constants';

export interface SimplifyDetail {
  descriptionHtml: string;
  skills: string[];
  /** Set when the description was cut at `SIMPLIFYJOBS_DETAIL_HTML_MAX`: the kept text is not the whole posting. */
  truncated?: true;
}

/** A mapped job, the key its detail is cached under (the feed row's id), and its job page. */
export interface SimplifyDetailTarget {
  job: JobPostDto;
  key: string;
  url: string;
}

/** The detail phase's clock and its time-budget signal; tests replace both. */
export const simplifyDetailRuntime: { now: () => number; budgetSignal: (ms: number) => AbortSignal } = {
  now: () => Date.now(),
  budgetSignal: (ms) => AbortSignal.timeout(ms),
};

const logger = new Logger('SimplifyJobsDetail');

const detailCache = new BoundedTtlCache<SimplifyDetail>(SIMPLIFYJOBS_DETAIL_CACHE_MAX, SIMPLIFYJOBS_DETAIL_CACHE_TTL_MS, () =>
  simplifyDetailRuntime.now(),
);

export function resetSimplifyDetailCache(): void {
  detailCache.clear();
}

export function simplifyJobPageUrl(rowId: string): string {
  return `${SIMPLIFYJOBS_JOB_PAGE_BASE}${encodeURIComponent(rowId)}`;
}

// Not `/cdn-cgi/challenge-platform/`: Cloudflare loads that script on ordinary pages too.
const CHALLENGE_RE = /_cf_chl_opt|<title>\s*(?:just a moment|attention required)/i;

/**
 * Whether a page that did not parse is a bot challenge (Cloudflare's markers). It only labels a
 * page `parseSimplifyDetail` already refused; the structured data decides whether there is a detail.
 */
export function looksLikeSimplifyChallenge(html: string): boolean {
  return CHALLENGE_RE.test(html);
}

const NEXT_DATA_RE = /<script[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;

/** Skill names from `__NEXT_DATA__`'s `jobPosting.skills`: trimmed, 1 to 60 chars, first casing of each kept. */
function skillsFromNextData(html: string): string[] {
  const body = NEXT_DATA_RE.exec(html)?.[1];
  if (!body) return [];
  let skills: unknown;
  try {
    skills = JSON.parse(body)?.props?.pageProps?.jobPosting?.skills;
  } catch {
    return [];
  }
  if (!Array.isArray(skills)) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const skill of skills) {
    const name = typeof skill?.name === 'string' ? skill.name.trim() : '';
    if (!name || name.length > SIMPLIFYJOBS_SKILL_MAX_CHARS || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
  }
  return names;
}

/**
 * The job page's JSON-LD description and the skills in its `__NEXT_DATA__`; `null` for a page
 * without a JSON-LD description (a challenge, an empty page), whatever skills it lists.
 */
export function parseSimplifyDetail(html: string): SimplifyDetail | null {
  for (const posting of parseJobPostingLd(html)) {
    const description = posting.description?.trim();
    if (!description) continue;
    const skills = skillsFromNextData(html);
    if (description.length <= SIMPLIFYJOBS_DETAIL_HTML_MAX) return { descriptionHtml: description, skills };
    return { descriptionHtml: description.slice(0, SIMPLIFYJOBS_DETAIL_HTML_MAX), skills, truncated: true };
  }
  return null;
}

/** Job pages one scrape may fetch: the depth's budget, capped by `SIMPLIFYJOBS_MAX_DETAIL_FETCHES`. */
export function simplifyDetailBudget(depth: string | undefined, env: NodeJS.ProcessEnv = process.env): number {
  const budget =
    depth && Object.prototype.hasOwnProperty.call(SIMPLIFYJOBS_DETAIL_BUDGET, depth)
      ? SIMPLIFYJOBS_DETAIL_BUDGET[depth as keyof typeof SIMPLIFYJOBS_DETAIL_BUDGET]
      : SIMPLIFYJOBS_DETAIL_BUDGET['detail-25'];
  const name = SIMPLIFYJOBS_ENV.maxDetailFetches;
  const raw = env[name]?.trim();
  if (!raw) return budget;
  if (!/^\d+$/.test(raw)) {
    logger.warn(`${name}=${raw} is not a non-negative integer; ignored`);
    return budget;
  }
  return Math.min(budget, Number(raw));
}

function formatDescription(html: string, format: DescriptionFormat | undefined): string | null {
  if (format === DescriptionFormat.HTML) return html;
  if (format === DescriptionFormat.PLAIN) return htmlToPlainText(html) || null;
  return markdownConverter(html) || htmlToPlainText(html) || null;
}

function applyDetail(job: JobPostDto, detail: SimplifyDetail, format: DescriptionFormat | undefined): void {
  const description = formatDescription(detail.descriptionHtml, format);
  if (!description) return;
  job.description = description;
  job.descriptionComplete = !detail.truncated;
  job.emails = extractEmails(description);
  const title = job.title.trim().toLowerCase();
  const skills = detail.skills.filter((skill) => skill.toLowerCase() !== title);
  job.skills = skills.length >= SIMPLIFYJOBS_MIN_SKILLS ? skills : null;
}

/** The HTTP status of a failed request, from axios' response or its message. */
function statusOf(err: unknown): number | undefined {
  const status = (err as { response?: { status?: unknown } })?.response?.status;
  if (typeof status === 'number') return status;
  const match = /status code (\d{3})/.exec((err as Error)?.message ?? '');
  return match ? Number(match[1]) : undefined;
}

/**
 * Give each job its page's full description and skills (Spec 10020 §4.1): cached
 * details first, at no cost, then sequential fetches of uncached pages in board
 * order (already newest first), until the budget, the time budget, the scrape's
 * abort signal or the host's first refusal ends it. Jobs not reached keep their
 * feed data. Returns a diagnostic only when a fetch failed.
 */
export async function enrichSimplifyJobs(
  client: Pick<HttpClient, 'get'>,
  targets: SimplifyDetailTarget[],
  input: ScraperInputDto,
  fetchAllowed = true,
): Promise<ScrapeDiagnostics | undefined> {
  const format = input.descriptionFormat;
  const uncached: SimplifyDetailTarget[] = [];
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

  const budget = fetchAllowed ? simplifyDetailBudget(input.descriptionDepth) : 0;
  // Spec 10024: 45 s at most, and over before the search's deadline.
  const timeBudget = detailTimeBudgetMs(SIMPLIFYJOBS_DETAIL_TIME_BUDGET_MS, undefined, simplifyDetailRuntime.now());
  const deadline = simplifyDetailRuntime.now() + timeBudget;
  const signal = getScrapeContext()?.signal;
  // Cancels a fetch still running when the time budget ends, so a slow page cannot carry the scrape past the fan-out deadline.
  const budgetSignal = simplifyDetailRuntime.budgetSignal(timeBudget);
  const stopped = (): boolean => budgetSignal.aborted || Boolean(signal?.aborted);
  let fetched = 0;
  let failed = 0;
  let firstFailure: ScrapeDiagnostics | undefined;

  for (const { job, key, url } of uncached) {
    if (fetched >= budget || simplifyDetailRuntime.now() >= deadline || stopped()) break;
    fetched++;
    try {
      const response = await client.get<string>(url, { responseType: 'text', signal: budgetSignal });
      const html = typeof response.data === 'string' ? response.data : '';
      const detail = parseSimplifyDetail(html);
      if (!detail) {
        failed++;
        if (looksLikeSimplifyChallenge(html)) {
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
      if (status === 404 || status === 410) continue; // the posting was taken down after the feed was read; keep its feed data
      failed++;
      firstFailure ??= classifyScrapeError(err);
    }
  }

  logger.log(`Simplify details: ${hits} cached, ${fetched} fetched, ${failed} failed (window ${timeBudget} ms)`);
  if (!firstFailure) return undefined;
  return new ScrapeDiagnostics(
    firstFailure.reason,
    `${failed} of ${fetched} detail fetches failed: ${firstFailure.detail ?? 'unknown error'}`,
  );
}

import { SourcePlugin } from '@ever-jobs/plugin';

/**
 * Dice Job Search — uses the Dice REST API as primary, HTML scraping as fallback.
 *
 * The REST API (`job-search-api.svc.dhigroupinc.com/v1/dice/jobs/search`)
 * returns structured JSON data and is much more reliable than HTML scraping.
 */
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import * as cheerio from 'cheerio';
import {
  IScraper,
  classifyScrapeError,
  ScrapeDiagnostics,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  CompensationDto,
  Site,
  getJobTypesFromString,
} from '@ever-jobs/models';
import {
  createHttpClient,
  extractSalary,
  parseLocationList,
} from '@ever-jobs/common';
import { BrowserPool } from '@ever-jobs/common';
import {
  DICE_API_URL,
  DICE_SEARCH_URL,
  DICE_API_HEADERS,
  DICE_HEADERS,
  DICE_PAGE_SIZE,
  DICE_CRAWL_POLICY,
  DICE_JOB_DETAIL_URL,
  DICE_SEARCH_FIELDS,
} from './dice.constants';
import { enrichDiceJobs, type DiceDetailTarget } from './dice.detail';
import { diceFoldCopies, foldDiceCopies, type DiceSearchItem } from './dice.fingerprint';
import type { DiceApiJob, DiceApiResponse } from './dice.types';

/** `workplaceTypes` lists with a single meaning (Spec 10018 §4.1); any other list leaves the work mode unset. */
const WORK_MODES: Readonly<Record<string, string>> = {
  Remote: 'Remote',
  Hybrid: 'Hybrid',
  'On-Site': 'On Site',
  'Hybrid,Remote': 'Hybrid or Remote',
};

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

/** Map one search API job; `null` when it has no title. */
export function mapDiceSearchJob(job: DiceApiJob): JobPostDto | null {
  const title = job.title;
  if (!title) return null;

  let jobUrl = job.detailsPageUrl ?? '';
  if (jobUrl && !jobUrl.startsWith('http')) jobUrl = `https://www.dice.com${jobUrl}`;
  if (!jobUrl && job.guid) jobUrl = `${DICE_JOB_DETAIL_URL}${job.guid}`;

  const locationStr = job.jobLocation?.displayName ?? null;
  const locationParsed = parseLocationList([locationStr]);

  const types = job.workplaceTypes?.length ? job.workplaceTypes : null;
  const workMode = types ? WORK_MODES[[...new Set(types)].sort().join(',')] : undefined;
  const isRemote = types
    ? types.includes('Remote')
    : job.isRemote ??
      ((locationStr?.toLowerCase().includes('remote') ?? false) || locationParsed.remoteMentioned);

  let compensation: CompensationDto | null = null;
  if (job.salary) {
    const parsed = extractSalary(job.salary);
    if (parsed.minAmount != null) {
      compensation = new CompensationDto({
        interval: parsed.interval as any,
        minAmount: parsed.minAmount,
        maxAmount: parsed.maxAmount,
        currency: parsed.currency ?? 'USD',
      });
    }
  }

  const summary = job.summary?.trim() ? job.summary : null;

  return new JobPostDto({
    id: `dice-${job.id ?? job.jobId ?? Math.abs(hashCode(jobUrl))}`,
    title,
    companyName: job.companyName ?? null,
    jobUrl,
    location: locationStr ? locationParsed.location : null,
    ...(locationParsed.locations.length > 0 ? { locations: locationParsed.locations } : {}),
    description: summary,
    ...(summary ? { descriptionComplete: false } : {}),
    compensation,
    datePosted: job.postedDate ?? job.modifiedDate ?? null,
    isRemote,
    ...(workMode ? { workFromHomeType: workMode } : {}),
    jobType: getJobTypesFromString(job.employmentType) ?? null,
    skills: [],
    site: Site.DICE,
  });
}

@SourcePlugin({
  site: Site.DICE,
  name: 'Dice',
  category: 'niche',
  crawl: DICE_CRAWL_POLICY,
})
@Injectable()
export class DiceService implements IScraper, OnModuleDestroy {
  private readonly logger = new Logger(DiceService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const resultsWanted = input.resultsWanted ?? 15;
    // A failed request (API, then HTML) is a ROUTING SIGNAL towards the fallbacks, not an
    // outcome. Only the last surface tried decides the result, so this is
    // reported solely when every fallback also comes back empty.
    let failure: ScrapeDiagnostics | undefined;

    // Primary: JSON API, then each job's page for its full description
    try {
      const targets = await this.scrapeWithApi(input, resultsWanted);
      if (targets.length > 0) {
        const detailClient = createHttpClient({
          proxies: input.proxies,
          caCert: input.caCert,
          timeout: input.requestTimeout,
          // Job pages live on www.dice.com; a redirect may not leave dice.com.
          allowedRedirectHosts: ['dice.com'],
        });
        detailClient.setHeaders(DICE_HEADERS);
        const diagnostics = await enrichDiceJobs(detailClient, targets, input);
        return new JobResponseDto(
          targets.map(({ job }) => job),
          diagnostics,
        );
      }
      this.logger.log('Dice API returned zero results, trying HTML fallback');
    } catch (err: any) {
      this.logger.warn(`Dice API failed: ${err.message}, trying HTML fallback`);
      failure = classifyScrapeError(err);
    }

    // Fallback 1: cheerio HTML scraping
    let cheerioJobs: JobPostDto[] = [];
    try {
      cheerioJobs = await this.scrapeWithCheerio(input, resultsWanted);
    } catch (err) {
      failure = classifyScrapeError(err);
    }
    if (cheerioJobs.length > 0) {
      return new JobResponseDto(cheerioJobs);
    }

    // Fallback 2: Playwright
    this.logger.log('Dice cheerio returned zero, falling back to Playwright');
    const playwrightJobs = await this.scrapeWithPlaywright(input, resultsWanted);
    return new JobResponseDto(
      playwrightJobs,
      playwrightJobs.length ? undefined : failure,
    );
  }

  // ── Primary: REST API ────────────────────────────────────────────────

  private async scrapeWithApi(
    input: ScraperInputDto,
    resultsWanted: number,
  ): Promise<DiceDetailTarget[]> {
    const client = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });
    client.setHeaders(DICE_API_HEADERS);

    // Spec 10043 — exact copies fold as pages arrive, so `resultsWanted` counts postings.
    const fold = diceFoldCopies();
    const items: DiceSearchItem[] = [];
    let kept: DiceSearchItem[] = [];
    let page = 1;
    const maxPages = Math.ceil(resultsWanted / DICE_PAGE_SIZE) + 1;

    while (kept.length < resultsWanted && page <= maxPages) {
      try {
        const url = new URL(DICE_API_URL);
        if (input.searchTerm) url.searchParams.set('q', input.searchTerm);
        if (input.location) url.searchParams.set('location', input.location);
        url.searchParams.set('page', String(page));
        url.searchParams.set('pageSize', String(DICE_PAGE_SIZE));
        url.searchParams.set('countryCode2', 'US');
        url.searchParams.set('language', 'en');
        url.searchParams.set('fields', DICE_SEARCH_FIELDS);

        this.logger.log(`Fetching Dice API page ${page}`);
        const response = await client.get<DiceApiResponse>(url.toString());
        const data = response.data;

        if (!data?.data?.length) break;

        for (const raw of data.data) {
          const job = mapDiceSearchJob(raw);
          if (job) items.push({ raw, job });
        }
        kept = fold ? foldDiceCopies(items) : items;

        // If we got fewer results than page size, there are no more pages
        if (data.data.length < DICE_PAGE_SIZE) break;

        page++;
      } catch (err: any) {
        this.logger.error(`Dice API error page ${page}: ${err.message}`);
        if (items.length === 0) throw err;
        break;
      }
    }

    return kept.slice(0, resultsWanted).map(({ raw, job }) => ({ job, key: raw.guid ?? job.jobUrl }));
  }

  // ── Fallback 1: Cheerio HTML ─────────────────────────────────────────

  private async scrapeWithCheerio(
    input: ScraperInputDto,
    resultsWanted: number,
  ): Promise<JobPostDto[]> {
    const client = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });
    client.setHeaders(DICE_HEADERS);

    const allJobs: JobPostDto[] = [];
    let page = 1;
    const maxPages = Math.ceil(resultsWanted / DICE_PAGE_SIZE) + 1;

    while (allJobs.length < resultsWanted && page <= maxPages) {
      try {
        const url = new URL(DICE_SEARCH_URL);
        if (input.searchTerm) url.searchParams.set('q', input.searchTerm);
        if (input.location) url.searchParams.set('location', input.location);
        url.searchParams.set('page', String(page));
        url.searchParams.set('pageSize', String(DICE_PAGE_SIZE));
        url.searchParams.set('countryCode', 'US');
        url.searchParams.set('language', 'en');

        this.logger.log(`Fetching Dice HTML page ${page}`);
        const response = await client.get<string>(url.toString());
        const jobs = this.parseHtml(response.data);
        if (jobs.length === 0) break;

        allJobs.push(...jobs);
        page++;
      } catch (err: any) {
        this.logger.error(`Dice HTML error page ${page}: ${err.message}`);
        if (allJobs.length === 0) throw err;
        break;
      }
    }

    return allJobs.slice(0, resultsWanted);
  }

  // ── Fallback 2: Playwright ───────────────────────────────────────────

  private async scrapeWithPlaywright(
    input: ScraperInputDto,
    resultsWanted: number,
  ): Promise<JobPostDto[]> {
    // Spec 10040 — no browser in this process: the step finds nothing instead of failing every search.
    if (!(await BrowserPool.isBrowserAvailable())) {
      this.logger.debug('Dice: no browser, Playwright step skipped');
      return [];
    }
    const proxy = input.proxies?.[0] ?? undefined;
    let page;

    try {
      page = await BrowserPool.getPage({ proxy });
      const timeoutMs = (input.requestTimeout ?? 30) * 1000;

      const url = new URL(DICE_SEARCH_URL);
      if (input.searchTerm) url.searchParams.set('q', input.searchTerm);
      if (input.location) url.searchParams.set('location', input.location);

      this.logger.log(`Dice Playwright: navigating to ${url.toString()}`);
      await BrowserPool.navigate(page, url.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: timeoutMs,
      });

      await page
        .waitForSelector('[data-cy="search-card"], dhi-search-card, .search-card, a[data-id]', { timeout: timeoutMs })
        .catch(() => undefined);

      const html = await page.content();
      const jobs = this.parseHtml(html);

      if (jobs.length === 0) {
        this.logger.warn('Dice Playwright: zero jobs — selectors may need updating');
      }

      this.logger.log(`Dice Playwright: extracted ${jobs.length} jobs`);
      return jobs.slice(0, resultsWanted);
    } catch (err: any) {
      this.logger.error(`Dice Playwright failed: ${err.message}`);
      return [];
    } finally {
      if (page) {
        const context = page.context();
        await page.close().catch(() => {});
        await context.close().catch(() => {});
      }
    }
  }

  // ── HTML parser ──────────────────────────────────────────────────────

  private parseHtml(html: string): JobPostDto[] {
    const $ = cheerio.load(html);
    const jobs: JobPostDto[] = [];

    const selectors = [
      '[data-cy="search-card"]',
      'dhi-search-card',
      '.search-card',
      'a[data-id]',
    ];

    let cards: cheerio.Cheerio<any> | null = null;
    for (const sel of selectors) {
      const found = $(sel);
      if (found.length > 0) {
        cards = found;
        break;
      }
    }

    if (!cards || cards.length === 0) return [];

    cards.each((_, el) => {
      try {
        const card = $(el);
        const titleEl = card.find('a.card-title-link, h5 a, [data-cy="card-title"]').first();
        const title = titleEl.text().trim() || card.find('a').first().text().trim();
        if (!title) return;

        let href = titleEl.attr('href') ?? card.find('a').first().attr('href') ?? '';
        if (href && !href.startsWith('http')) href = `https://www.dice.com${href}`;
        if (!href) return;

        const company = card.find('[data-cy="search-result-company-name"], .card-company').text().trim() || null;
        const location = card.find('[data-cy="search-result-location"], .card-location').text().trim() || null;
        const locationParsed = parseLocationList([location]);
        const salaryText = card.find('[data-cy="search-result-salary"], .card-salary').text().trim() || null;
        const dateText = card.find('[data-cy="card-posted-date"], .card-posted-date').text().trim() || null;

        let compensation = null;
        if (salaryText) {
          const parsed = extractSalary(salaryText);
          if (parsed.minAmount != null) {
            compensation = {
              interval: parsed.interval,
              minAmount: parsed.minAmount,
              maxAmount: parsed.maxAmount,
              currency: parsed.currency ?? 'USD',
            };
          }
        }

        const idMatch = href.match(/\/job-detail\/([^/?]+)/);
        const id = idMatch ? `dice-${idMatch[1]}` : `dice-${Math.abs(hashCode(href))}`;

        jobs.push(new JobPostDto({
          id,
          title,
          companyName: company,
          jobUrl: href,
          location: location ? locationParsed.location : null,
          ...(locationParsed.locations.length > 0
            ? { locations: locationParsed.locations }
            : {}),
          compensation: compensation as any,
          datePosted: dateText,
          site: Site.DICE,
        }));
      } catch {
        // Skip individual card errors
      }
    });

    return jobs;
  }

  async onModuleDestroy(): Promise<void> {
    await BrowserPool.close();
  }

}

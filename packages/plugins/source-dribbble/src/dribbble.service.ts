import { SourcePlugin } from '@ever-jobs/plugin';

/**
 * Dribbble Jobs — design-focused job board.
 *
 * Parses the job cards of the Dribbble jobs board HTML with cheerio
 * (Spec 10017).
 */
import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import {
  classifyScrapeError,
  ScrapeDiagnostics,
  IScraper,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  LocationDto,
  CompensationDto,
  Site,
} from '@ever-jobs/models';
import { createHttpClient, extractSalary, parseLocationList } from '@ever-jobs/common';

const DRIBBBLE_BASE_URL = 'https://dribbble.com';
const DRIBBBLE_JOBS_URL = 'https://dribbble.com/jobs';

const textOf = (el: cheerio.Cheerio<any>): string => el.text().replace(/\s+/g, ' ').trim();

const HEADERS: Record<string, string> = {
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
};

@SourcePlugin({
  site: Site.DRIBBBLE,
  name: 'Dribbble',
  category: 'niche',
})
@Injectable()
export class DribbbleService implements IScraper {
  private readonly logger = new Logger(DribbbleService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const resultsWanted = input.resultsWanted ?? 15;
    const client = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });
    client.setHeaders(HEADERS);

    const allJobs: JobPostDto[] = [];
    let diagnostics: ScrapeDiagnostics | undefined;

    try {
      const url = new URL(DRIBBBLE_JOBS_URL);
      if (input.searchTerm) url.searchParams.set('keyword', input.searchTerm);
      if (input.location) url.searchParams.set('location', input.location);

      this.logger.log(`Fetching Dribbble Jobs: ${url.toString()}`);
      const response = await client.get<string>(url.toString());
      const html = response.data;

      allJobs.push(...this.parseHtml(html));
    } catch (err: any) {
      this.logger.error(`Dribbble Jobs scrape failed: ${err.message}`);
      diagnostics = classifyScrapeError(err);
    }

    return new JobResponseDto(allJobs.slice(0, resultsWanted), diagnostics);
  }

  private parseHtml(html: string): JobPostDto[] {
    const $ = cheerio.load(html);
    const jobs: JobPostDto[] = [];

    const selectors = [
      'li.job-list-item',
      '.job-listing',
      '[class*="JobCard"]',
      'li[class*="job"]',
      'article[class*="job"]',
      '.jobs-list a, .job-board-list a',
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
        const titleEl = card.find('h2 a, h3 a, a[class*="title"]').first();
        const title =
          textOf(card.find('.job-board-job-title').first()) ||
          titleEl.text().trim() ||
          card.find('a').first().text().trim();
        if (!title) return;

        let href =
          card.find('a.job-link').attr('href') ?? titleEl.attr('href') ?? card.find('a[href]').first().attr('href') ?? '';
        if (!href) return;
        if (href.startsWith('/')) href = `${DRIBBBLE_BASE_URL}${href}`;
        href = href.split('?')[0];

        const company =
          textOf(card.find('.job-board-job-company').first()) ||
          card.find('[class*="company"], .job-company').text().trim() ||
          null;
        const location =
          textOf(card.find('.job-additional-details-container .location-container').first()) ||
          textOf(card.find('[class*="location"], .job-location').first()) ||
          null;
        const salary = card.find('[class*="salary"]').text().trim() || null;

        let compensation = null;
        if (salary) {
          const parsed = extractSalary(salary);
          if (parsed.minAmount != null) {
            compensation = new CompensationDto({
              interval: parsed.interval as any,
              minAmount: parsed.minAmount,
              maxAmount: parsed.maxAmount,
              currency: parsed.currency ?? 'USD',
            });
          }
        }

        const locationParsed = parseLocationList([location]);
        const isRemote =
          (location?.toLowerCase().includes('remote') ?? false) ||
          locationParsed.remoteMentioned;
        const jobNumber = /\/jobs\/(\d+)-/.exec(href)?.[1];
        const id = `dribbble-${jobNumber ?? Math.abs(this.hashCode(href))}`;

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
          isRemote,
          site: Site.DRIBBBLE,
        }));
      } catch {
        // Skip card errors
      }
    });

    return jobs;
  }

  private hashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }
    return hash;
  }
}

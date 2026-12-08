import { SourcePlugin } from '@ever-jobs/plugin';

import { Injectable, Logger } from '@nestjs/common';
import {
  classifyScrapeError,
  IScraper,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  LocationDto,
  CompensationDto,
  CompensationInterval,
  getCompensationInterval,
  ScrapeDiagnostics,
  Site,
  DescriptionFormat,
} from '@ever-jobs/models';
import { createHttpClient, extractEmails, markdownToPlainText, toDateOnly } from '@ever-jobs/common';
import {
  FOURDAYWEEK_API_URL,
  FOURDAYWEEK_CRAWL_POLICY,
  FOURDAYWEEK_HEADERS,
  FOURDAYWEEK_MAX_PAGE_SIZE,
  FOURDAYWEEK_MAX_PAGES,
  FOURDAYWEEK_SALARY_DIVISOR,
  FOURDAYWEEK_WORK_FROM_HOME_TYPES,
} from './fourdayweek.constants';
import { FourDayWeekJob, FourDayWeekPage, FourDayWeekTag } from './fourdayweek.types';

@SourcePlugin({
  site: Site.FOURDAYWEEK,
  name: '4DayWeek',
  category: 'remote',
  crawl: FOURDAYWEEK_CRAWL_POLICY,
})
@Injectable()
export class FourDayWeekService implements IScraper {
  private readonly logger = new Logger(FourDayWeekService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const resultsWanted = input.resultsWanted ?? 25;
    const limit = Math.min(resultsWanted, FOURDAYWEEK_MAX_PAGE_SIZE);
    const q = input.searchTerm?.trim();

    this.logger.log(`4DayWeek scrape: search="${q ?? ''}" limit=${resultsWanted}`);

    const http = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });

    const jobs: JobPostDto[] = [];
    const seenIds = new Set<string>();
    let diagnostics: ScrapeDiagnostics | undefined;

    for (let page = 1; page <= FOURDAYWEEK_MAX_PAGES && jobs.length < resultsWanted; page++) {
      const seenBefore = seenIds.size;
      let body: FourDayWeekPage;
      try {
        const response = await http.get<FourDayWeekPage>(FOURDAYWEEK_API_URL, {
          headers: FOURDAYWEEK_HEADERS,
          params: { page, limit, ...(q ? { q } : {}) },
        });
        body = response.data;
      } catch (err: any) {
        this.logger.error(`4DayWeek scrape error on page ${page}: ${err.message}`);
        diagnostics = classifyScrapeError(err);
        break;
      }

      if (!Array.isArray(body?.data)) {
        this.logger.warn(`4DayWeek page ${page} has no data array`);
        diagnostics = new ScrapeDiagnostics('unknown', 'unexpected response shape');
        break;
      }

      for (const raw of body.data) {
        if (jobs.length >= resultsWanted) break;
        if (!raw?.id || seenIds.has(String(raw.id))) continue;
        seenIds.add(String(raw.id));
        try {
          const job = this.mapJob(raw, input.descriptionFormat);
          if (job) jobs.push(job);
        } catch (err: any) {
          this.logger.warn(`Error mapping 4DayWeek job ${raw.id}: ${err.message}`);
        }
      }

      if (body.data.length === 0 || body.has_more !== true || seenIds.size === seenBefore) break;
    }

    this.logger.log(`4DayWeek mapped ${jobs.length} jobs`);
    return new JobResponseDto(jobs, diagnostics);
  }

  private mapJob(raw: FourDayWeekJob, descriptionFormat?: DescriptionFormat): JobPostDto | null {
    if (!raw.title || !raw.url) return null;

    let description = raw.description?.trim() ? raw.description : null;
    if (description && descriptionFormat === DescriptionFormat.PLAIN) {
      description = markdownToPlainText(description);
    }

    const locations = (raw.locations ?? [])
      .filter((loc) => loc && (loc.city || loc.state || loc.country))
      .sort((a, b) => Number(b.is_primary === true) - Number(a.is_primary === true))
      .map((loc) => new LocationDto({ city: loc.city ?? null, state: loc.state ?? null, country: loc.country ?? null }));

    const arrangement = raw.work_arrangement?.trim().toLowerCase() ?? '';
    const workFromHomeType = FOURDAYWEEK_WORK_FROM_HOME_TYPES[arrangement];
    const skills = this.skillNames(raw.skills, raw.stack, raw.tools);

    return new JobPostDto({
      id: `4dayweek-${raw.id}`,
      title: raw.title,
      companyName: raw.company?.name || null,
      companyLogo: raw.company?.logo_url || null,
      companyUrl: raw.company?.website || null,
      jobUrl: raw.url,
      location: locations[0] ?? null,
      ...(locations.length > 0 ? { locations } : {}),
      description,
      ...(description ? { descriptionComplete: true } : {}),
      compensation: this.compensation(raw),
      datePosted: toDateOnly(raw.posted_at),
      isRemote: arrangement === 'remote',
      ...(workFromHomeType ? { workFromHomeType } : {}),
      emails: extractEmails(description),
      site: Site.FOURDAYWEEK,
      skills: skills.length > 0 ? skills : null,
    });
  }

  /** The names of every list, trimmed and de-duplicated case-insensitively (first spelling kept). */
  private skillNames(...lists: (FourDayWeekTag[] | null | undefined)[]): string[] {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const tag of lists.flatMap((list) => list ?? [])) {
      const name = tag?.name?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      names.push(name);
    }
    return names;
  }

  private compensation(raw: FourDayWeekJob): CompensationDto | null {
    const amount = (value: number | null | undefined): number | null =>
      typeof value === 'number' && Number.isFinite(value) && value > 0 ? value / FOURDAYWEEK_SALARY_DIVISOR : null;
    const minAmount = amount(raw.salary_min);
    const maxAmount = amount(raw.salary_max);
    if (minAmount == null && maxAmount == null) return null;

    return new CompensationDto({
      interval: raw.salary_period ? getCompensationInterval(raw.salary_period) : CompensationInterval.YEARLY,
      minAmount,
      maxAmount,
      currency: raw.salary_currency || 'USD',
    });
  }
}

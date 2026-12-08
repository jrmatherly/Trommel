import { SourcePlugin } from '@ever-jobs/plugin';

import { Injectable, Logger } from '@nestjs/common';
import {
  classifyScrapeError,
  ScrapeDiagnostics,
  IScraper,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  LocationDto,
  CompensationDto,
  CompensationInterval,
  getCompensationInterval,
  Site,
  DescriptionFormat,
} from '@ever-jobs/models';
import {
  createHttpClient,
  htmlToPlainText,
  markdownConverter,
  extractEmails,
  toDateOnly,
  toExpiresAt,
} from '@ever-jobs/common';
import { HIMALAYAS_API_URL, HIMALAYAS_HEADERS, HIMALAYAS_PAGE_SIZE } from './himalayas.constants';
import { HimalayasJob, HimalayasApiResponse } from './himalayas.types';

@SourcePlugin({
  site: Site.HIMALAYAS,
  name: 'Himalayas',
  category: 'remote',
})
@Injectable()
export class HimalayasService implements IScraper {
  private readonly logger = new Logger(HimalayasService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const resultsWanted = input.resultsWanted ?? 15;

    const client = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });
    client.setHeaders(HIMALAYAS_HEADERS);

    const jobs: JobPostDto[] = [];
    let diagnostics: ScrapeDiagnostics | undefined;
    const seenIds = new Set<string>();
    let offset = input.offset ?? 0;

    while (jobs.length < resultsWanted) {
      const limit = Math.min(HIMALAYAS_PAGE_SIZE, resultsWanted - jobs.length);

      this.logger.log(`Fetching Himalayas jobs (offset=${offset}, limit=${limit})`);

      try {
        const response = await client.get<HimalayasApiResponse>(HIMALAYAS_API_URL, {
          params: { limit, offset },
        });

        const rawJobs = response.data?.jobs ?? [];
        if (rawJobs.length === 0) {
          this.logger.log('No more Himalayas jobs available');
          break;
        }

        this.logger.log(`Himalayas returned ${rawJobs.length} jobs (total available: ${response.data?.totalCount ?? 'unknown'})`);

        for (const raw of rawJobs) {
          if (jobs.length >= resultsWanted) break;

          const jobId = `himalayas-${raw.guid}`;
          if (seenIds.has(jobId)) continue;
          seenIds.add(jobId);

          try {
            const job = this.mapJob(raw, input.descriptionFormat);
            if (job) jobs.push(job);
          } catch (err: any) {
            this.logger.warn(`Error mapping Himalayas job ${raw.guid}: ${err.message}`);
          }
        }

        offset += rawJobs.length;

        // Stop if we got fewer results than requested (last page)
        if (rawJobs.length < limit) break;
      } catch (err: any) {
        this.logger.error(`Himalayas scrape error: ${err.message}`);
        diagnostics = classifyScrapeError(err);
        break;
      }
    }

    return new JobResponseDto(jobs, diagnostics);
  }

  private mapJob(raw: HimalayasJob, descriptionFormat?: DescriptionFormat): JobPostDto | null {
    if (!raw.title || !raw.applicationLink) return null;

    // Process description (Himalayas returns HTML)
    let description: string | null = raw.description ?? null;
    if (description) {
      if (descriptionFormat === DescriptionFormat.PLAIN) {
        description = htmlToPlainText(description);
      } else if (descriptionFormat === DescriptionFormat.MARKDOWN) {
        description = markdownConverter(description) ?? description;
      }
    }

    // Build compensation
    let compensation: CompensationDto | null = null;
    const hasMin = raw.minSalary != null && raw.minSalary !== 0;
    const hasMax = raw.maxSalary != null && raw.maxSalary !== 0;
    if (hasMin || hasMax) {
      compensation = new CompensationDto({
        interval: raw.salaryPeriod ? getCompensationInterval(raw.salaryPeriod) : CompensationInterval.YEARLY,
        minAmount: raw.minSalary ?? null,
        maxAmount: raw.maxSalary ?? null,
        currency: raw.currency ?? 'USD',
      });
    }

    // Every country the job is open to (Spec 10031); an empty list means open
    // to every country, so it stays a location without one.
    const locations = (raw.locationRestrictions ?? []).map((country) => new LocationDto({ country }));
    const location = locations[0] ?? new LocationDto({ country: null });

    // Parse date from Unix timestamp (seconds)
    let datePosted: string | null = null;
    if (raw.pubDate) {
      try {
        datePosted = toDateOnly(raw.pubDate * 1000);
      } catch {
        datePosted = null;
      }
    }
    const expiresAt = toExpiresAt(raw.expiryDate);

    return new JobPostDto({
      id: `himalayas-${raw.guid}`,
      title: raw.title,
      companyName: raw.companyName ?? null,
      companyLogo: raw.companyLogo ?? null,
      jobUrl: raw.applicationLink,
      applyUrl: raw.applicationLink,
      location,
      ...(locations.length > 0 ? { locations } : {}),
      description,
      ...(description?.trim() ? { descriptionComplete: true } : {}),
      compensation,
      datePosted,
      ...(expiresAt ? { expiresAt } : {}),
      isRemote: true,
      employmentType: raw.employmentType ?? null,
      jobLevel: raw.seniority?.join(', ') ?? null,
      emails: extractEmails(description),
      site: Site.HIMALAYAS,
    });
  }
}

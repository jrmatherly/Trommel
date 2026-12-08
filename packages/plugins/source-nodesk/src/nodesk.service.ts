import { SourcePlugin } from '@ever-jobs/plugin';

import { Injectable, Logger } from '@nestjs/common';
import {
  classifyScrapeError,
  IScraper,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  ScrapeDiagnostics,
  Site,
} from '@ever-jobs/models';
import { createHttpClient, decodeHtmlEntities, extractEmails } from '@ever-jobs/common';
import { NODESK_FEED_URL, NODESK_HEADERS } from './nodesk.constants';
import { NoDeskFeedItem } from './nodesk.types';

/** The text of the first `<tag>` in `xml`, CDATA unwrapped; `null` when absent. */
function tagText(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (!match) return null;
  return match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
}

/** The feed's items; `null` when the body is not an RSS feed. */
export function parseNoDeskFeed(xml: string): NoDeskFeedItem[] | null {
  if (!/<rss[\s>]/i.test(xml)) return null;
  const items: NoDeskFeedItem[] = [];
  for (const block of xml.split(/<item>/i).slice(1)) {
    const item = block.split(/<\/item>/i)[0];
    const title = tagText(item, 'title');
    const link = tagText(item, 'link');
    if (!title || !link) continue;
    items.push({ title, link, pubDate: tagText(item, 'pubDate'), description: tagText(item, 'description') });
  }
  return items;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The day an RFC 822 `pubDate` names in its own offset ("Tue, 08 Dec 2026 01:30:00 +0200" is 2026-12-08), as YYYY-MM-DD. */
export function feedDay(pubDate: string | null): string | null {
  const match = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(pubDate ?? '');
  const month = match ? MONTHS.indexOf(match[2].toLowerCase()) : -1;
  if (!match || month < 0) return null;
  // A day the month does not have ("31 Feb") is no date.
  const day = Number(match[1]);
  if (day < 1 || day > new Date(Date.UTC(Number(match[3]), month + 1, 0)).getUTCDate()) return null;
  return `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

/** "Role at Company" split on the last " at "; a title without one is all role. */
export function splitNoDeskTitle(title: string): { role: string; company: string | null } {
  const at = title.lastIndexOf(' at ');
  if (at <= 0) return { role: title, company: null };
  return { role: title.slice(0, at).trim(), company: title.slice(at + 4).trim() || null };
}

@SourcePlugin({
  site: Site.NODESK,
  name: 'NoDesk',
  category: 'remote',
})
@Injectable()
export class NoDeskService implements IScraper {
  private readonly logger = new Logger(NoDeskService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const limit = input.resultsWanted ?? 100;
    try {
      const http = createHttpClient({ proxies: input.proxies, caCert: input.caCert, timeout: input.requestTimeout });
      const response = await http.get<string>(NODESK_FEED_URL, { headers: NODESK_HEADERS });
      const items = parseNoDeskFeed(String(response.data ?? ''));
      if (!items) {
        this.logger.warn('NoDesk: the feed URL did not answer an RSS feed');
        return new JobResponseDto([], new ScrapeDiagnostics('unknown', 'the feed URL did not answer an RSS feed'));
      }

      const jobs = items.map((item) => this.mapItem(item));
      const term = input.searchTerm?.trim().toLowerCase();
      const matching = term
        ? jobs.filter((job) => `${job.title}\n${job.description ?? ''}`.toLowerCase().includes(term))
        : jobs;
      this.logger.log(`NoDesk: ${items.length} in the feed, ${matching.length} match, returning ${Math.min(limit, matching.length)}`);
      return new JobResponseDto(matching.slice(0, limit));
    } catch (err: any) {
      this.logger.error(`NoDesk scrape error: ${err.message}`);
      return new JobResponseDto([], classifyScrapeError(err));
    }
  }

  private mapItem(item: NoDeskFeedItem): JobPostDto {
    const { role, company } = splitNoDeskTitle(decodeHtmlEntities(item.title));
    // The feed carries plain text only, so every description format gets it as is.
    const description = item.description ? decodeHtmlEntities(item.description) : null;
    const slug = item.link.replace(/\/+$/, '').split('/').pop() ?? item.link;

    return new JobPostDto({
      id: `nodesk-${slug}`,
      title: role,
      companyName: company,
      jobUrl: item.link,
      description,
      compensation: null,
      datePosted: feedDay(item.pubDate),
      isRemote: true,
      emails: extractEmails(description),
      site: Site.NODESK,
    });
  }
}

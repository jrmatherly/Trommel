import { SourcePlugin } from '@ever-jobs/plugin';

/**
 * BuiltIn.com — tech-focused job board.
 *
 * Spec 10016: keyword runs read the robots-allowed path search pages
 * `/jobs/<category>/search/<slug>`, list mode `/jobs/dev-engineering`, and
 * every field comes from the HTML job cards.
 */
import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import {
  IScraper,
  classifyScrapeError,
  ScrapeDiagnostics,
  ScraperInputDto,
  JobResponseDto,
  JobPostDto,
  CompensationDto,
  CompensationInterval,
  Site,
} from '@ever-jobs/models';
import {
  createHttpClient,
  getScrapeContext,
  parseLocationList,
} from '@ever-jobs/common';
import {
  BUILTIN_BASE_URL,
  BUILTIN_CARDS_PER_PAGE,
  BUILTIN_CRAWL_POLICY,
  BUILTIN_DEFAULT_CATEGORY,
  BUILTIN_HEADERS,
  BUILTIN_LIST_TIME_BUDGET_MS,
  BUILTIN_MAX_PAGES,
  BUILTIN_REFUSED_PATH_PATTERNS,
  BUILTIN_TERM_CATEGORIES,
} from './builtin.constants';

const SKILL_MAX_CHARS = 60;

const WORK_MODES: Readonly<Record<string, string | undefined>> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  'in-office': 'On Site',
  'remote or hybrid': 'Hybrid or Remote',
};

/** A search term as Built In's path slug: `c++` to `cpp`, `ux/ui` to `ux-ui`. */
export function builtInSlug(term: string): string {
  return term
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\+\+/g, 'pp')
    .replace(/#/g, '-sharp')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The category a slug searches in; any `sales-engineer` term goes to `sales`, which robots.txt allows. */
function builtInCategory(slug: string): string {
  if (BUILTIN_TERM_CATEGORIES[slug]) return BUILTIN_TERM_CATEGORIES[slug];
  return slug.includes('sales-engineer') ? 'sales' : BUILTIN_DEFAULT_CATEGORY;
}

/**
 * The page URL for a term (path search) or for list mode, or `null` when the
 * path matches a robots.txt `Disallow` rule. Never carries a `search` query.
 */
export function builtInSearchUrl(
  searchTerm: string | undefined,
  page: number,
  remote = false,
): string | null {
  const slug = searchTerm ? builtInSlug(searchTerm) : '';
  const prefix = remote ? '/jobs/remote' : '/jobs';
  const path = slug
    ? `${prefix}/${builtInCategory(slug)}/search/${slug}`
    : `${prefix}/${BUILTIN_DEFAULT_CATEGORY}`;
  if (BUILTIN_REFUSED_PATH_PATTERNS.some((pattern) => pattern.test(path))) return null;
  return `${BUILTIN_BASE_URL}${path}${page >= 2 ? `?page=${page}` : ''}`;
}

/** Every job card on a search or list page. */
export function parseBuiltInCards(html: string): JobPostDto[] {
  const $ = cheerio.load(html);
  const jobs: JobPostDto[] = [];
  $('[data-id="job-card"]').each((_, el) => {
    const job = parseCard($, $(el));
    if (job) jobs.push(job);
  });
  return jobs;
}

function parseCard($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>): JobPostDto | null {
  const id = /^job-card-(\d+)$/.exec(card.attr('id') ?? '')?.[1];
  const titleLink = card.find('[data-id="job-card-title"]').first();
  const title = titleLink.text().trim();
  if (!id || !title) return null;

  const companyLink = card.find('[data-id="company-title"]').first();
  const iconText = (icon: string): string =>
    card.find(`i.${icon}`).first().parent().parent().find('span.font-barlow').first().text().trim();

  const workMode = iconText('fa-house-building');
  const summary = card.find(`#drop-data-${id} div.fs-sm`).first().text().trim();
  const { location, locations } = parseLocationList(cardLocations(card, iconText('fa-location-dot')));
  const compensation = parseSalary(iconText('fa-sack-dollar'));
  const skills = cardSkills($, card, title);

  return new JobPostDto({
    id: `builtin-${id}`,
    title,
    companyName: companyLink.text().trim() || null,
    companyUrl: absoluteUrl(companyLink.attr('href')),
    jobUrl: absoluteUrl(titleLink.attr('href')) ?? `${BUILTIN_BASE_URL}/job/${id}`,
    location,
    ...(locations.length ? { locations } : {}),
    description: summary || null,
    ...(summary ? { descriptionComplete: false } : {}),
    compensation,
    ...(skills.length ? { skills } : {}),
    ...(WORK_MODES[workMode.toLowerCase()] ? { workFromHomeType: WORK_MODES[workMode.toLowerCase()] } : {}),
    isRemote: /\bremote\b/i.test(workMode),
    site: Site.BUILTIN,
  });
}

function cardLocations(card: cheerio.Cheerio<any>, text: string): string[] {
  const tooltip = card.find('[aria-label="Job locations"]').attr('data-bs-title');
  if (tooltip) {
    const entries = [...tooltip.matchAll(/<div[^>]*>([^<]*)<\/div>/g)].map((m) => m[1].trim()).filter(Boolean);
    if (entries.length) return entries;
  }
  return text ? [text] : [];
}

function cardSkills($: cheerio.CheerioAPI, card: cheerio.Cheerio<any>, title: string): string[] {
  const seen = new Set<string>([title.toLowerCase()]);
  const skills: string[] = [];
  const label = card.find('span').filter((_, el) => $(el).text().trim() === 'Top Skills:').first();
  label.next().find('span').each((_, el) => {
    const skill = $(el).text().trim();
    const key = skill.toLowerCase();
    if (!skill || skill.length > SKILL_MAX_CHARS || seen.has(key)) return;
    seen.add(key);
    skills.push(skill);
  });
  return skills;
}

function parseSalary(text: string): CompensationDto | null {
  const match = /^\$?([\d.,]+)(K?)\s*-\s*\$?([\d.,]+)(K?)\s+(Annually|Hourly)$/i.exec(text);
  if (!match) return null;
  const amount = (digits: string, k: string): number =>
    Number(digits.replace(/,/g, '')) * (k ? 1000 : 1);
  const hourly = match[5].toLowerCase() === 'hourly';
  const minAmount = amount(match[1], match[2]);
  const maxAmount = amount(match[3], match[4]);
  // Some cards pair an amount with the wrong unit ("36K-37K Hourly", "50-55 Annually"): drop that pay rather than guess.
  if (hourly ? maxAmount >= 1000 : minAmount < 1000) return null;
  return new CompensationDto({
    interval: hourly ? CompensationInterval.HOURLY : CompensationInterval.YEARLY,
    minAmount,
    maxAmount,
    currency: 'USD',
  });
}

function absoluteUrl(href: string | undefined): string | null {
  if (!href) return null;
  return href.startsWith('/') ? `${BUILTIN_BASE_URL}${href}` : href;
}

/** Every word of the term appears as a whole word in the title or the summary. */
function matchesTerm(job: JobPostDto, words: readonly string[]): boolean {
  const text = `${job.title} ${job.description ?? ''}`.toLowerCase();
  return words.every((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
  });
}

@SourcePlugin({
  site: Site.BUILTIN,
  name: 'BuiltIn',
  category: 'niche',
  crawl: BUILTIN_CRAWL_POLICY,
})
@Injectable()
export class BuiltInService implements IScraper {
  private readonly logger = new Logger(BuiltInService.name);

  async scrape(input: ScraperInputDto): Promise<JobResponseDto> {
    const resultsWanted = input.resultsWanted ?? 15;
    const term = input.searchTerm?.trim() || undefined;
    const remote = Boolean(input.isRemote) || /remote/i.test(input.location ?? '');
    const words = term ? term.toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean) : [];
    const maxPages = Math.min(Math.ceil(resultsWanted / BUILTIN_CARDS_PER_PAGE), BUILTIN_MAX_PAGES);
    const deadline = Date.now() + BUILTIN_LIST_TIME_BUDGET_MS;
    const signal = getScrapeContext()?.signal;

    const client = createHttpClient({
      proxies: input.proxies,
      caCert: input.caCert,
      timeout: input.requestTimeout,
    });
    client.setHeaders(BUILTIN_HEADERS);

    const jobs: JobPostDto[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= maxPages && jobs.length < resultsWanted; page++) {
      if (page > 1 && (Date.now() >= deadline || signal?.aborted)) break;
      const url = builtInSearchUrl(term, page, remote);
      if (!url) {
        return new JobResponseDto([], new ScrapeDiagnostics('robots_disallowed', `robots.txt disallows the BuiltIn search for "${term}"`));
      }

      let html: string;
      try {
        html = (await client.get<string>(url)).data;
      } catch (err) {
        this.logger.warn(`BuiltIn page ${page} failed: ${(err as Error).message}`);
        return new JobResponseDto(jobs.slice(0, resultsWanted), classifyScrapeError(err));
      }

      const cards = parseBuiltInCards(html);
      const fresh = cards.filter((job) => !seen.has(job.id!));
      fresh.forEach((job) => seen.add(job.id!));
      jobs.push(...(words.length ? fresh.filter((job) => matchesTerm(job, words)) : fresh));
      if (cards.length < BUILTIN_CARDS_PER_PAGE || fresh.length === 0) break;
    }

    this.logger.log(`BuiltIn: ${jobs.length} jobs for "${term ?? ''}"`);
    return new JobResponseDto(jobs.slice(0, resultsWanted));
  }
}

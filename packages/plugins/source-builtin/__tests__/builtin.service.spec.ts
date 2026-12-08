import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockGet = jest.fn();
const mockScrapeContext = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
  getScrapeContext: () => mockScrapeContext(),
}));

import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache } from '@ever-jobs/common';
import { CompensationInterval, JobPostDto, ScraperInputDto } from '@ever-jobs/models';
import {
  BuiltInService,
  builtInSearchUrl,
  builtInSlug,
  parseBuiltInCards,
} from '../src/builtin.service';
import {
  BUILTIN_DEFAULT_CATEGORY,
  BUILTIN_LIST_TIME_BUDGET_MS,
  BUILTIN_REFUSED_PATH_PATTERNS,
  BUILTIN_TERM_CATEGORIES,
} from '../src/builtin.constants';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const SEARCH = fixture('search-software-engineer.2026-12-07.html');
const PAGE_2 = fixture('dev-engineering-p2.2026-12-07.html');
const REMOTE = fixture('remote-search-software-engineer.2026-12-07.html');
const DATA = fixture('search-data-engineer.data-analytics.2026-12-07.html');
const ROBOTS = fixture('robots.2026-12-07.txt');
const ASSAY_TERMS: string[] = JSON.parse(fixture('assay-search-terms.2026-12-07.json')).terms;

const byId = (jobs: JobPostDto[], id: string): JobPostDto => {
  const job = jobs.find((j) => j.id === `builtin-${id}`);
  if (!job) throw new Error(`no card ${id}`);
  return job;
};

const robotsAllows = async (url: string): Promise<boolean> => {
  const decision = await new RobotsTxtCache().check(url, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({
    status: 200,
    body: ROBOTS,
  }));
  return decision.allowed;
};

const scrape = (input: Partial<ScraperInputDto>) => new BuiltInService().scrape(new ScraperInputDto(input as never));

beforeEach(() => {
  mockGet.mockReset();
  mockScrapeContext.mockReset();
});

describe('parseBuiltInCards', () => {
  it('maps every card of a path search page', () => {
    const jobs = parseBuiltInCards(SEARCH);

    expect(jobs).toHaveLength(25);
    for (const job of jobs) {
      expect(job.id).toMatch(/^builtin-\d+$/);
      expect(job.jobUrl).toMatch(/^https:\/\/builtin\.com\/job\/.+\/\d+$/);
      expect(job.companyName).toBeTruthy();
      expect(job.description?.length).toBeGreaterThan(100);
      expect(job.descriptionComplete).toBe(false);
      expect(job.location).toBeTruthy();
      expect(job.skills?.map((s) => s.toLowerCase())).not.toContain(job.title.toLowerCase());
    }
    expect(jobs.filter((j) => j.compensation).length).toBe(15);
  });

  it('reads salary, skills once each, and the company', () => {
    const job = byId(parseBuiltInCards(PAGE_2), '12904833');

    expect(job.title).toBe('Senior Full-Stack Software Engineer (JavaScript)');
    expect(job.companyName).toBe('Kensho Technologies');
    expect(job.companyUrl).toBe('https://builtin.com/company/kensho-technologies');
    expect(job.compensation).toMatchObject({
      interval: CompensationInterval.YEARLY,
      minAmount: 150_000,
      maxAmount: 225_000,
      currency: 'USD',
    });
    expect(job.skills?.filter((s) => s === 'Git')).toEqual(['Git']);
    expect(job.skills).toContain('Next.Js');
    expect(job.location).toMatchObject({ city: 'Cambridge', state: 'MA' });
  });

  it.each([
    ['12278534', '36K-37K Hourly', DATA],
    ['12523062', '50-55 Annually', REMOTE],
  ])('drops pay whose amount does not fit its unit: card %s, %s', (id, _pay, html) => {
    expect(byId(parseBuiltInCards(html), id).compensation).toBeNull();
  });

  it('lists each place of an "N Locations" card', () => {
    const job = byId(parseBuiltInCards(PAGE_2), '12891851');

    expect(job.locations!.length).toBeGreaterThan(1);
    expect(job.locations!.every((l) => l.city || l.state || l.country)).toBe(true);
  });

  it.each([
    [PAGE_2, '12904833', 'Hybrid', 'Hybrid', false],
    [PAGE_2, '12881276', 'In-Office', 'On Site', false],
    [PAGE_2, '12869105', 'Remote', 'Remote', true],
    [REMOTE, '12041894', 'Remote or Hybrid', 'Hybrid or Remote', true],
    [REMOTE, '12727936', 'In-Office or Remote', undefined, true],
    [PAGE_2, '9691914', '(none)', undefined, false],
  ])('maps the work mode of card %#: %s %s', (html, id, _label, workFromHomeType, isRemote) => {
    const job = byId(parseBuiltInCards(html), id);

    expect(job.workFromHomeType).toBe(workFromHomeType);
    expect(job.isRemote).toBe(isRemote);
  });
});

describe('builtInSearchUrl', () => {
  const extraTerms = ['c++', 'node.js', 'ux/ui'];

  it('turns terms into path slugs', () => {
    expect(builtInSlug('c++')).toBe('cpp');
    expect(builtInSlug('node.js')).toBe('node-js');
    expect(builtInSlug('ux/ui')).toBe('ux-ui');
    expect(builtInSlug('AR/VR developer')).toBe('ar-vr-developer');
    expect(builtInSlug('développeur')).toBe('developpeur');
  });

  it('sends a term to the category whose jobs it names', () => {
    expect(builtInSearchUrl('data engineer', 1)).toBe('https://builtin.com/jobs/data-analytics/search/data-engineer');
    expect(builtInSearchUrl('sales engineer', 1)).toBe('https://builtin.com/jobs/sales/search/sales-engineer');
    expect(builtInSearchUrl('software engineer', 2)).toBe(
      'https://builtin.com/jobs/dev-engineering/search/software-engineer?page=2',
    );
    expect(builtInSearchUrl('software engineer', 1, true)).toBe(
      'https://builtin.com/jobs/remote/dev-engineering/search/software-engineer',
    );
    expect(builtInSearchUrl(undefined, 3)).toBe('https://builtin.com/jobs/dev-engineering?page=3');
    expect(builtInSearchUrl('senior sales engineer', 1)).toBe(
      'https://builtin.com/jobs/sales/search/senior-sales-engineer',
    );
  });

  it('emits only robots-allowed URLs without a search query, for every Assay term and list mode', async () => {
    const urls: string[] = [];
    for (const remote of [false, true]) {
      for (const term of [...ASSAY_TERMS, ...extraTerms]) {
        for (let page = 1; page <= 4; page++) urls.push(builtInSearchUrl(term, page, remote)!);
      }
      for (let page = 1; page <= 40; page++) urls.push(builtInSearchUrl(undefined, page, remote)!);
    }

    expect(ASSAY_TERMS).toHaveLength(54);
    expect(urls.every(Boolean)).toBe(true);
    for (const url of urls) {
      const parsed = new URL(url);
      expect([...parsed.searchParams.keys()].filter((k) => k !== 'page')).toEqual([]);
      expect(await robotsAllows(url)).toBe(true);
    }
  });

  it('refuses exactly the paths robots.txt refuses', async () => {
    const categories = [BUILTIN_DEFAULT_CATEGORY, ...new Set(Object.values(BUILTIN_TERM_CATEGORIES))];
    const slugs = [...ASSAY_TERMS, 'other', 'travel', 'retail'].map(builtInSlug);
    let refused = 0;
    for (const prefix of ['/jobs', '/jobs/remote']) {
      for (const category of categories) {
        for (const slug of slugs) {
          const path = `${prefix}/${category}/search/${slug}`;
          const allowed = await robotsAllows(`https://builtin.com${path}`);
          expect([path, BUILTIN_REFUSED_PATH_PATTERNS.some((p) => p.test(path))]).toEqual([path, !allowed]);
          if (!allowed) refused++;
        }
      }
    }
    expect(refused).toBeGreaterThan(0);
    expect(builtInSearchUrl('other', 1)).toBeNull();
  });
});

describe('BuiltInService.scrape', () => {
  it('reports robots_disallowed for a refused term without a request', async () => {
    const result = await scrape({ searchTerm: 'other', resultsWanted: 25 });

    expect(mockGet).not.toHaveBeenCalled();
    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('robots_disallowed');
  });

  it('reports a 500 as fetch_error, not an empty board', async () => {
    mockGet.mockRejectedValue(new Error('Request failed with status code 500'));

    const result = await scrape({ searchTerm: 'software engineer', resultsWanted: 25 });

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });

  it('keeps the jobs of earlier pages when a later page fails', async () => {
    mockGet
      .mockResolvedValueOnce({ data: SEARCH })
      .mockRejectedValueOnce(new Error('Request failed with status code 503'));

    const result = await scrape({ searchTerm: 'software engineer', resultsWanted: 50 });

    expect(result.jobs.length).toBe(24);
    expect(result.diagnostics?.reason).toBe('fetch_error');
  });

  it('pages a path search, filters off-topic cards and caps at resultsWanted', async () => {
    mockGet.mockResolvedValueOnce({ data: SEARCH }).mockResolvedValueOnce({ data: PAGE_2 });

    const result = await scrape({ searchTerm: 'software engineer', resultsWanted: 30 });

    expect(mockGet.mock.calls.map((c) => c[0])).toEqual([
      'https://builtin.com/jobs/dev-engineering/search/software-engineer',
      'https://builtin.com/jobs/dev-engineering/search/software-engineer?page=2',
    ]);
    expect(result.jobs).toHaveLength(30);
    expect(result.jobs.map((j) => j.title)).not.toContain('Cloud Software Developer');
    expect(result.diagnostics).toBeUndefined();
  });

  it('stops when a page repeats the jobs already seen', async () => {
    mockGet.mockResolvedValue({ data: PAGE_2 });

    const result = await scrape({ resultsWanted: 100 });

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0][0]).toBe('https://builtin.com/jobs/dev-engineering');
    expect(result.jobs).toHaveLength(25);
  });

  it('asks for remote pages when the request is remote', async () => {
    mockGet.mockResolvedValue({ data: REMOTE });

    await scrape({ searchTerm: 'software engineer', location: 'Remote', resultsWanted: 10 });

    expect(mockGet.mock.calls[0][0]).toBe('https://builtin.com/jobs/remote/dev-engineering/search/software-engineer');
  });

  it('stops paging once the scrape is aborted', async () => {
    const controller = new AbortController();
    mockScrapeContext.mockReturnValue({ signal: controller.signal });
    mockGet.mockImplementation(async () => {
      controller.abort();
      return { data: PAGE_2 };
    });

    const result = await scrape({ resultsWanted: 100 });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(result.jobs).toHaveLength(25);
  });

  it('stops list mode at the time budget', async () => {
    let now = 1_000_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const pages = [SEARCH, PAGE_2, REMOTE];
    mockGet.mockImplementation(async () => {
      now += BUILTIN_LIST_TIME_BUDGET_MS / 2;
      return { data: pages.shift() ?? SEARCH };
    });

    try {
      const result = await scrape({ resultsWanted: 1000 });

      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(result.jobs.length).toBe(50);
    } finally {
      clock.mockRestore();
    }
  });
});

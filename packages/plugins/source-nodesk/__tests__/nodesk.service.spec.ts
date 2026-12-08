import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DescriptionFormat, ScraperInputDto, Site } from '@ever-jobs/models';

const mockGet = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return { ...actual, createHttpClient: jest.fn(() => ({ get: mockGet, setHeaders: jest.fn() })) };
});

import { NoDeskService } from '../src';

// Spec 10039 — nodesk reads https://nodesk.co/remote-jobs/index.xml.
const FEED = readFileSync(join(__dirname, 'fixtures', 'remote-jobs.2026-12-08.xml'), 'utf8');

function feedWith(title: string): string {
  return `<rss version="2.0"><channel><item><title>${title}</title><link>https://nodesk.co/remote-jobs/x-role/</link><guid>https://nodesk.co/remote-jobs/x-role/</guid><pubDate>Tue, 08 Dec 2026 10:00:00 +0200</pubDate><description>Text</description></item></channel></rss>`;
}

async function scrape(body: string, input: Partial<ScraperInputDto> = {}) {
  mockGet.mockReset().mockResolvedValue({ status: 200, data: body, headers: {} });
  return new NoDeskService().scrape(
    new ScraperInputDto({ siteType: [Site.NODESK], descriptionFormat: DescriptionFormat.PLAIN, ...input }),
  );
}

describe('NoDeskService (Spec 10039)', () => {
  it('maps the feed: role and company, link, id, date and description', async () => {
    const { jobs } = await scrape(FEED);
    expect(jobs.map((j) => [j.title, j.companyName])).toEqual([
      ['Paid Media Specialist (Facebook Ads & Google Ads)', 'Noventra Group Europe'],
      ['Manager or Sr. Manager | DSP & Carrier Sourcing', 'Burq, Inc.'],
      ['Offensive Security Engineer - AMER', 'ClickHouse'],
    ]);
    const [first] = jobs;
    expect(first.jobUrl).toBe('https://nodesk.co/remote-jobs/noventra-group-europe-paid-media-specialist-facebook-ads-google-ads/');
    expect(first.id).toBe('nodesk-noventra-group-europe-paid-media-specialist-facebook-ads-google-ads');
    expect(first.datePosted).toBe('2026-12-08');
    expect(first.description).toMatch(/^Noventra Europe supports premium retail/);
    expect(first.isRemote).toBe(true);
    expect(first.site).toBe(Site.NODESK);
  });

  it("dates a job by the feed's own day, not the UTC day", async () => {
    const early = feedWith('Engineer at Acme').replace('Tue, 08 Dec 2026 10:00:00 +0200', 'Tue, 08 Dec 2026 01:30:00 +0200');
    const { jobs } = await scrape(early);
    expect(jobs[0].datePosted).toBe('2026-12-08');
  });

  it('gives no date for a day that does not exist', async () => {
    const bad = feedWith('Engineer at Acme').replace('Tue, 08 Dec 2026 10:00:00 +0200', 'Tue, 31 Feb 2026 10:00:00 +0200');
    const { jobs } = await scrape(bad);
    expect(jobs[0].datePosted).toBeNull();
  });

  it('splits on the last " at "', async () => {
    const { jobs } = await scrape(feedWith('Head of Data at Scale at Acme'));
    expect([jobs[0].title, jobs[0].companyName]).toEqual(['Head of Data at Scale', 'Acme']);
  });

  it('keeps a title with no " at " whole, with no company', async () => {
    const { jobs } = await scrape(feedWith('Engineer'));
    expect([jobs[0].title, jobs[0].companyName]).toEqual(['Engineer', null]);
  });

  it('filters on searchTerm and caps at resultsWanted', async () => {
    expect((await scrape(FEED, { searchTerm: 'security' })).jobs.map((j) => j.companyName)).toEqual(['ClickHouse']);
    expect((await scrape(FEED, { resultsWanted: 2 })).jobs).toHaveLength(2);
  });

  it('requests the feed with no plugin User-Agent', async () => {
    await scrape(FEED);
    const [url, options] = mockGet.mock.calls[0];
    expect(url).toBe('https://nodesk.co/remote-jobs/index.xml');
    expect(Object.keys(options?.headers ?? {}).map((k) => k.toLowerCase())).not.toContain('user-agent');
  });

  it('reports a body that is not a feed as a failure', async () => {
    const out = await scrape('<html>Not found</html>');
    expect(out.jobs).toEqual([]);
    expect(out.diagnostics?.reason).toBeDefined();
    expect(out.diagnostics?.reason).not.toBe('ok');
  });
});

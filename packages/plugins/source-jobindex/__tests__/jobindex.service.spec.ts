import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DescriptionFormat, ScraperInputDto, Site } from '@ever-jobs/models';

const mockGet = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return {
    ...actual,
    createHttpClient: jest.fn(() => ({ get: mockGet, setHeaders: jest.fn() })),
  };
});

import { JobindexService } from '../src';

// Two items of one feed response (2026-12-11). Jobindex escapes the HTML in
// <description> as entities; the second item holds a salary-icon <svg>.
const FEED = readFileSync(join(__dirname, 'fixtures', 'jobindex-rss.xml'), 'utf8');

async function descriptions(descriptionFormat: DescriptionFormat): Promise<string[]> {
  mockGet.mockResolvedValueOnce({ data: FEED });
  const response = await new JobindexService().scrape(
    new ScraperInputDto({ siteType: [Site.JOBINDEX], resultsWanted: 10, descriptionFormat }),
  );
  expect(response.jobs).toHaveLength(2);
  return response.jobs.map((job) => job.description ?? '');
}

describe('JobindexService descriptions (Spec 10060)', () => {
  it('converts the escaped HTML to Markdown', async () => {
    for (const text of await descriptions(DescriptionFormat.MARKDOWN)) {
      expect(text).not.toMatch(/<(div|a|img)\b/i);
      expect(text).not.toContain('\\_');
      expect(text).toMatch(/\p{L}{4,}/u);
    }
  });

  it('converts the escaped HTML to plain text', async () => {
    for (const text of await descriptions(DescriptionFormat.PLAIN)) {
      expect(text).not.toMatch(/<[a-z]/i);
      expect(text).toMatch(/\p{L}{4,}/u);
    }
  });

  it('returns HTML, not escaped text, for the html format', async () => {
    for (const text of await descriptions(DescriptionFormat.HTML)) {
      expect(text).toMatch(/<div\b/i);
      expect(text).not.toContain('&#x3C;');
      expect(text).not.toContain('&lt;');
    }
  });

  it("drops the salary icon's svg title from Markdown (Spec 10059)", async () => {
    const [, withIcon] = await descriptions(DescriptionFormat.MARKDOWN);
    expect(withIcon).toContain('26-32.000 kr./md.');
    expect(withIcon).not.toContain('Løn:');
  });
});

describe('JobindexService decodes the feed once (Spec 10060)', () => {
  it('keeps escaped text in the posting as text', async () => {
    mockGet.mockResolvedValueOnce({
      data:
        '<rss><channel><item><title>Udvikler</title><link>https://www.jobindex.dk/vis-job/h1</link>' +
        '<description>&#x3C;p&#x3E;Use List&#x26;lt;T&#x26;gt; and R&#x26;amp;D&#x3C;/p&#x3E;</description>' +
        '</item></channel></rss>',
    });
    const response = await new JobindexService().scrape(
      new ScraperInputDto({
        siteType: [Site.JOBINDEX],
        resultsWanted: 10,
        descriptionFormat: DescriptionFormat.PLAIN,
      }),
    );
    expect(response.jobs[0].description).toBe('Use List<T> and R&D');
  });
});

describe('JobindexService failures', () => {
  it('reports a failed feed request as fetch_error, not an empty result', async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 503'), {
      response: { status: 503 },
    }));
    const response = await new JobindexService().scrape(
      new ScraperInputDto({ siteType: [Site.JOBINDEX], resultsWanted: 10 }),
    );
    expect(response.jobs).toEqual([]);
    expect(response.diagnostics?.reason).toBe('fetch_error');
  });
});

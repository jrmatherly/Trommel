import 'reflect-metadata';
import { ScraperInputDto, Site } from '@ever-jobs/models';

const mockGet = jest.fn();
jest.mock('@ever-jobs/common', () => {
  const actual = jest.requireActual('@ever-jobs/common');
  return {
    ...actual,
    createHttpClient: jest.fn(() => ({ get: mockGet, setHeaders: jest.fn() })),
  };
});

import { CryptoJobsListService } from '../src';

function item(id: string, mediaUrl: string): string {
  return `<item>
    <title>Engineer ${id}</title>
    <link>https://cryptojobslist.com/jobs/engineer-${id}</link>
    <guid>https://cryptojobslist.com/jobs/engineer-${id}</guid>
    <dc:creator>Acme</dc:creator>
    <media:content url="${mediaUrl}" medium="image"/>
  </item>`;
}

async function logos(...mediaUrls: string[]): Promise<Array<string | null | undefined>> {
  mockGet.mockResolvedValueOnce({
    data: `<rss><channel>${mediaUrls.map((url, i) => item(String(i), url)).join('')}</channel></rss>`,
  });
  const response = await new CryptoJobsListService().scrape(
    new ScraperInputDto({ siteType: [Site.CRYPTOJOBSLIST], resultsWanted: 10 }),
  );
  return response.jobs.map((job) => job.companyLogo);
}

describe('CryptoJobsListService companyLogo', () => {
  it('keeps an absolute http(s) logo URL', async () => {
    expect(await logos('https://cdn.example.com/a.png', 'http://cdn.example.com/b.png')).toEqual([
      'https://cdn.example.com/a.png',
      'http://cdn.example.com/b.png',
    ]);
  });

  it('drops a logo that is not an absolute http(s) URL, such as the feed\'s literal "null"', async () => {
    expect(await logos('null', 'undefined', '/logo.png', 'data:image/png;base64,AAAA')).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

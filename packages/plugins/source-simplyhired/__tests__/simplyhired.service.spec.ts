import 'reflect-metadata';

const mockRequest = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockRequest, setHeaders: jest.fn() }),
  randomSleep: jest.fn().mockResolvedValue(undefined),
  BrowserPool: {
    getPage: jest.fn().mockRejectedValue(new Error('no browser in unit tests')),
    navigate: jest.fn(),
    isBrowserAvailable: jest.fn().mockResolvedValue(false),
  },
}));

import { BrowserPool } from '@ever-jobs/common';
import { DescriptionFormat, ScraperInputDto } from '@ever-jobs/models';
import { SimplyHiredService } from '../src/simplyhired.service';

// SEC-19: a failed request must stay distinguishable from an empty board.
describe('SimplyHiredService failure diagnostics', () => {
  it('simplyhired: a request that fails with a 503 is reported as one diagnostic, not as an empty board', async () => {
    mockRequest.mockRejectedValue(new Error('Request failed with status code 503'));

    const result = await new SimplyHiredService().scrape(new ScraperInputDto({ searchTerm: 'engineer' } as never));

    expect(result.jobs).toEqual([]);
    expect(result.diagnostics?.reason).toBe('fetch_error');
    expect(result.diagnostics?.detail).toContain('503');
  });

  it('skips the browser step when there is no browser (Spec 10040)', async () => {
    mockRequest.mockRejectedValue(new Error('Request failed with status code 503'));
    (BrowserPool.getPage as jest.Mock).mockClear();

    await new SimplyHiredService().scrape(new ScraperInputDto({ searchTerm: 'engineer' } as never));

    expect(BrowserPool.getPage).not.toHaveBeenCalled();
  });
});

describe('SimplyHiredService detail parsing', () => {
  const service = new SimplyHiredService() as any;

  it('uses JobPosting JSON-LD for the current job and ignores similar jobs', () => {
    const html = `
      <html>
        <body>
          <main>
            <h1>Administrative Assistant</h1>
            <section>
              <h2>Job Details</h2>
              <p>Full-time</p>
              <p>$22.58 - $27.19 an hour</p>
              <h2>Qualifications</h2>
              <span>Administrative experience</span>
              <span>Productivity software</span>
              <h2>Full Job Description</h2>
              <p>Position Description:</p>
              <p>MUST HAVE PREVIOUS EXPERIENCE!!!!</p>
              <p>Responsibilities:</p>
              <p>Answer and direct phone calls</p>
            </section>
          </main>
          <aside>
            <h2>Our Most Similar Jobs</h2>
            <a>Office Assistant</a>
            <p>A-OK Portable Services</p>
          </aside>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "JobPosting",
              "title": "Administrative Assistant",
              "description": "<p>Position Description:</p><p>MUST HAVE PREVIOUS EXPERIENCE!!!!</p><p>Responsibilities:</p><p>Answer and direct phone calls</p>",
              "datePosted": "2026-06-30T01:52:48.992Z",
              "employmentType": "FULL_TIME",
              "hiringOrganization": {"name": "CERTITEMP OF GEORGIA LLC"},
              "jobLocation": {
                "@type": "Place",
                "address": {
                  "@type": "PostalAddress",
                  "addressLocality": "Macon",
                  "addressRegion": "GA",
                  "addressCountry": "US"
                }
              },
              "baseSalary": {
                "@type": "MonetaryAmount",
                "currency": "USD",
                "value": {
                  "@type": "QuantitativeValue",
                  "minValue": 22.58,
                  "maxValue": 27.19,
                  "unitText": "HOUR"
                }
              }
            }
          </script>
        </body>
      </html>
    `;

    const detail = service.parseDetailHtml(html, DescriptionFormat.PLAIN);

    expect(detail.title).toBe('Administrative Assistant');
    expect(detail.companyName).toBe('CERTITEMP OF GEORGIA LLC');
    expect(detail.location.city).toBe('Macon');
    expect(detail.location.state).toBe('GA');
    expect(detail.description).toContain('Position Description');
    expect(detail.description).toContain('Answer and direct phone calls');
    expect(detail.description).not.toContain('Our Most Similar Jobs');
    expect(detail.description).not.toContain('A-OK Portable Services');
    expect(detail.compensation.minAmount).toBe(22.58);
    expect(detail.compensation.maxAmount).toBe(27.19);
    expect(detail.employmentType).toBe('FULL_TIME');
    expect(detail.skills).toEqual([
      'Administrative experience',
      'Productivity software',
    ]);
  });

  it('rejects CSS fragments as descriptions', () => {
    expect(service.usefulDescription('.css-lvyu5j{margin-right:10px;}Macon, GA')).toBeNull();
  });
});

// Spec 10066 (F17): remote comes from the card label or a JSON-LD TELECOMMUTE flag, never page text.
describe('SimplyHiredService remote and card location (Spec 10066)', () => {
  const DETAIL_URL = 'https://www.simplyhired.com/job/abc123';
  const searchPage = (label: string) => `
    <html><body>
      <div data-testid="searchSerpJob">
        <h2><a href="/job/abc123">Field Technician</a></h2>
        <span data-testid="companyName">Acme Corp</span>
        <span data-testid="searchSerpJobLocation">${label}</span>
      </div>
    </body></html>`;
  const remoteControlPage = (jsonLd = '') => `
    <html><body>
      <main><h1>Field Technician</h1><p>Join our remote control team building drones.</p></main>
      ${jsonLd}
    </body></html>`;
  const ld = (extra: string) => `<script type="application/ld+json">
    {"@context":"https://schema.org","@type":"JobPosting","title":"Field Technician",
     "hiringOrganization":{"name":"Acme Corp"}${extra}}
  </script>`;

  const run = async (label: string, detail: string | Error) => {
    mockRequest.mockReset();
    mockRequest.mockImplementation(async (url: string) => {
      if (url === DETAIL_URL) {
        if (detail instanceof Error) throw detail;
        return { data: detail };
      }
      return { data: searchPage(label) };
    });
    const result = await new SimplyHiredService().scrape(
      new ScraperInputDto({ searchTerm: 'technician', resultsWanted: 1 } as never),
    );
    expect(result.jobs).toHaveLength(1);
    return result.jobs[0];
  };

  it('a card "Austin, TX" whose page only says "remote control" is not remote', async () => {
    expect((await run('Austin, TX', remoteControlPage())).isRemote).toBe(false);
  });

  it('a card labelled "Remote" is remote', async () => {
    expect((await run('Remote', remoteControlPage())).isRemote).toBe(true);
  });

  it('a card labelled "Remote" stays remote when the JSON-LD has no TELECOMMUTE flag', async () => {
    expect((await run('Remote', remoteControlPage(ld('')))).isRemote).toBe(true);
  });

  it('a JSON-LD TELECOMMUTE flag makes a card "Austin, TX" remote', async () => {
    const page = remoteControlPage(ld(',"jobLocationType":"TELECOMMUTE"'));
    expect((await run('Austin, TX', page)).isRemote).toBe(true);
  });

  it('a card labelled "Remote" carries no city when the detail fetch fails', async () => {
    const job = await run('Remote', new Error('Request failed with status code 503'));
    expect(job.isRemote).toBe(true);
    expect(job.location).toBeNull();
  });

  it('a card "Remote in Austin, TX" is remote with city Austin when the detail fetch fails', async () => {
    const job = await run('Remote in Austin, TX', new Error('Request failed with status code 503'));
    expect(job.isRemote).toBe(true);
    expect(job.location?.city).toBe('Austin');
    expect(job.location?.state).toBe('TX');
  });

  it('a card with no location label leaves isRemote null', async () => {
    expect((await run('', remoteControlPage())).isRemote).toBeNull();
  });

  it('parses the card label into city and state when the detail fetch fails', async () => {
    const job = await run('Austin, TX', new Error('Request failed with status code 503'));
    expect(job.location?.city).toBe('Austin');
    expect(job.location?.state).toBe('TX');
  });
});

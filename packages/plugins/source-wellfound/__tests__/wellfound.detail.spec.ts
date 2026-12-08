import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache, extractLdJsonBlocks } from '@ever-jobs/common';
import { collectListings, getApolloData, jobUrlFor, planRoutes, WellfoundNextData } from '../src';
import { parseWellfoundDetail, wellfoundDetailBudget } from '../src/wellfound.detail';
import { loadJsonFixture, readFixture } from './fixtures/builders';

/** Spec 10019: the job page's JSON-LD description, and which job pages robots.txt allows. */

const DETAIL = readFixture('detail-5243535.2026-12-07.html');
const ROBOTS = readFixture('robots.2026-12-07.txt');

/** The captured page with its JSON-LD description replaced. */
const withDescription = (description: string): string => {
  const posting = extractLdJsonBlocks(DETAIL)[0] as Record<string, unknown>;
  return `<html><head><script type="application/ld+json">${JSON.stringify({ ...posting, description })}</script></head></html>`;
};

const allowed = async (url: string): Promise<boolean> =>
  (await new RobotsTxtCache().check(url, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({ status: 200, body: ROBOTS })))
    .allowed;

describe('parseWellfoundDetail', () => {
  it('reads the full description HTML from the JSON-LD JobPosting', () => {
    const detail = parseWellfoundDetail(DETAIL);
    expect(detail?.descriptionHtml.length).toBeGreaterThan(10_000);
    expect(detail?.descriptionHtml.startsWith('<p><em>Ora | Full-Time | Remote (US)')).toBe(true);
    expect(detail?.descriptionHtml).not.toContain('&lt;');
  });

  it.each(['detail-5243570.2026-12-07.html', 'detail-3429086.2026-12-07.html'])('reads %s too', (name) => {
    expect(parseWellfoundDetail(readFixture(name))?.descriptionHtml.length).toBeGreaterThan(3000);
  });

  it('gives null for a challenge page and a blank description', () => {
    expect(parseWellfoundDetail(readFixture('interstitial.synthetic.html'))).toBeNull();
    expect(parseWellfoundDetail(withDescription(''))).toBeNull();
    expect(parseWellfoundDetail(withDescription('  \n '))).toBeNull();
    expect(parseWellfoundDetail('')).toBeNull();
  });

  it('reads a posting whose text contains a challenge phrase', () => {
    expect(parseWellfoundDetail(withDescription('<p>Just a moment: attention required on day one.</p>'))?.descriptionHtml).toContain(
      'Just a moment',
    );
  });

  it('caps the kept HTML at 50,000 characters', () => {
    expect(parseWellfoundDetail(withDescription(`<p>${'x'.repeat(60_000)}</p>`))?.descriptionHtml).toHaveLength(50_000);
  });
});

describe('robots.txt', () => {
  it('allows the job page of every captured listing', async () => {
    const urls = (['jobs-feed', 'role-location.p1', 'role-remote.p2'] as const).flatMap((name) =>
      collectListings(getApolloData(loadJsonFixture<WellfoundNextData>(`${name}.2026-12-07.json`))).map((p) =>
        jobUrlFor(String(p.listing.id), (p.listing.slug as string | null) ?? null),
      ),
    );
    expect(urls).toHaveLength(22);
    for (const url of urls) {
      expect(url).not.toContain('?');
      expect(await allowed(url)).toBe(true);
    }
  });

  it('allows every list page the plugin builds, page 2 included', async () => {
    const inputs = [
      {},
      { searchTerm: 'software engineer' },
      { searchTerm: 'software engineer', location: 'San Francisco, CA' },
      { searchTerm: 'software engineer', isRemote: true },
      { location: 'Austin' },
    ];
    for (const input of inputs) {
      for (const attempt of planRoutes(input)) {
        expect(await allowed(attempt.url(1))).toBe(true);
        expect(await allowed(attempt.url(2))).toBe(true);
      }
    }
  });
});

describe('wellfoundDetailBudget', () => {
  it.each([
    [undefined, 25],
    ['board', 0],
    ['detail-25', 25],
    ['detail-all', 25],
    ['unknown', 25],
    ['toString', 25],
  ])('depth %s gives %d', (depth, budget) => {
    expect(wellfoundDetailBudget(depth, {})).toBe(budget);
  });

  it.each([
    ['3', 'detail-25', 3],
    ['0', 'detail-all', 0],
    ['500', 'detail-25', 25],
    [' 7 ', undefined, 7],
    ['', undefined, 25],
  ])('WELLFOUND_MAX_DETAIL_FETCHES=%j caps depth %s at %d', (cap, depth, budget) => {
    expect(wellfoundDetailBudget(depth, { WELLFOUND_MAX_DETAIL_FETCHES: cap })).toBe(budget);
  });

  it.each(['-1', '2.5', 'many'])('ignores WELLFOUND_MAX_DETAIL_FETCHES=%s with a warning', (cap) => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(wellfoundDetailBudget('detail-25', { WELLFOUND_MAX_DETAIL_FETCHES: cap })).toBe(25);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('WELLFOUND_MAX_DETAIL_FETCHES'));
    warn.mockRestore();
  });
});

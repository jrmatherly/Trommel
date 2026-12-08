import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '@nestjs/common';
import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache, extractLdJsonBlocks } from '@ever-jobs/common';
import { looksLikeSimplifyChallenge, parseSimplifyDetail, simplifyDetailBudget, simplifyJobPageUrl } from '../src/simplifyjobs.detail';

/** Spec 10020: the job page's JSON-LD description and `__NEXT_DATA__` skills, and which pages robots.txt allows. */

const read = (name: string): string => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const APPLE = read('job-09b85c76.2026-12-07.html');
const ASCENSION = read('job-1fbefab0.2026-12-07.html');
const ROBOTS = read('robots.2026-12-07.txt');

const NEXT_DATA_RE = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;
const nextData = (html: string) => JSON.parse(NEXT_DATA_RE.exec(html)![1]);

/** The Apple page with its JSON-LD description and its `__NEXT_DATA__` skills replaced. */
const page = ({ description, skills }: { description?: string; skills?: unknown }): string => {
  const posting = extractLdJsonBlocks(APPLE)[0] as Record<string, unknown>;
  const nd = nextData(APPLE);
  if (skills !== undefined) nd.props.pageProps.jobPosting.skills = skills;
  return (
    `<html><head><script type="application/ld+json">${JSON.stringify({ ...posting, ...(description !== undefined ? { description } : {}) })}</script></head>` +
    `<body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nd)}</script></body></html>`
  );
};

const allowed = async (url: string): Promise<boolean> =>
  (await new RobotsTxtCache().check(url, EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({ status: 200, body: ROBOTS })))
    .allowed;

describe('parseSimplifyDetail', () => {
  it('reads the full description HTML from the JSON-LD and the skills from __NEXT_DATA__', () => {
    const detail = parseSimplifyDetail(APPLE);
    expect(detail?.descriptionHtml).toHaveLength(3388);
    expect(detail?.descriptionHtml.startsWith('<h3>Summary</h3><p>Imagine helping millions of people')).toBe(true);
    expect(detail?.descriptionHtml).toContain('Minimum Qualifications');
    expect(detail?.descriptionHtml).not.toContain('&lt;');
    expect(detail?.skills).toEqual([
      'Software Testing',
      'Data Visualization',
      'Data Structures & Algorithms',
      'Machine Learning',
      'Data Engineering',
      'iOS/Swift',
      'REST APIs',
      'Objective-C',
      'DevOps',
    ]);
  });

  it('reads the second capture, with one skill', () => {
    const detail = parseSimplifyDetail(ASCENSION);
    expect(detail?.descriptionHtml).toHaveLength(5926);
    expect(detail?.skills).toEqual(['Data Analysis']);
  });

  it('gives null for a challenge, an empty page and a blank description, skills or not', () => {
    expect(parseSimplifyDetail(read('challenge.synthetic.html'))).toBeNull();
    expect(parseSimplifyDetail('')).toBeNull();
    expect(parseSimplifyDetail(page({ description: '' }))).toBeNull();
    expect(parseSimplifyDetail(page({ description: '  \n ' }))).toBeNull();
    expect(nextData(page({ description: '' })).props.pageProps.jobPosting.skills).toHaveLength(9);
  });

  it('reads a posting whose text contains a challenge phrase', () => {
    expect(parseSimplifyDetail(page({ description: '<p>Just a moment: verifying you are human is our product.</p>' }))?.descriptionHtml).toContain(
      'Just a moment',
    );
  });

  it('keeps the description with no skills when __NEXT_DATA__ is missing or malformed', () => {
    const ld = APPLE.match(/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/)![0];
    expect(parseSimplifyDetail(ld)?.skills).toEqual([]);
    expect(parseSimplifyDetail(`${ld}<script id="__NEXT_DATA__" type="application/json">{not json</script>`)?.skills).toEqual([]);
    expect(parseSimplifyDetail(page({ skills: null }))?.skills).toEqual([]);
  });

  it('trims, drops blank, non-string and over-60-character names, and dedupes case-insensitively keeping the first casing', () => {
    const skills = [
      { name: ' Python ' },
      { name: 'python' },
      { name: 'AWS' },
      { name: '' },
      { name: 42 },
      null,
      { name: 'x'.repeat(61) },
      { name: 'y'.repeat(60) },
      { name: 'C/C++' },
    ];
    expect(parseSimplifyDetail(page({ skills }))?.skills).toEqual(['Python', 'AWS', 'y'.repeat(60), 'C/C++']);
  });

  it('caps the kept HTML at 50,000 characters', () => {
    expect(parseSimplifyDetail(page({ description: `<p>${'x'.repeat(60_000)}</p>` }))?.descriptionHtml).toHaveLength(50_000);
  });
});

describe('looksLikeSimplifyChallenge', () => {
  it('flags the challenge page and neither captured job page', () => {
    expect(looksLikeSimplifyChallenge(read('challenge.synthetic.html'))).toBe(true);
    expect(looksLikeSimplifyChallenge(APPLE)).toBe(false);
    expect(looksLikeSimplifyChallenge(ASCENSION)).toBe(false);
    expect(looksLikeSimplifyChallenge('<html><body><h1>We are updating this posting</h1></body></html>')).toBe(false);
    // Every live job page loads this Cloudflare script; the dated captures had it trimmed out (findings F29).
    expect(looksLikeSimplifyChallenge(`<html><head><script defer src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></head><body></body></html>`)).toBe(false);
  });
});

describe('job page URLs and robots.txt', () => {
  it('builds /p/{id} from the feed row id', () => {
    expect(simplifyJobPageUrl('09b85c76-5ea9-4efa-a54a-fe5548e6c474')).toBe('https://simplify.jobs/p/09b85c76-5ea9-4efa-a54a-fe5548e6c474');
    expect(simplifyJobPageUrl('a/../b?c')).toBe('https://simplify.jobs/p/a%2F..%2Fb%3Fc');
  });

  it('allows the job page and its 308 target, and refuses the page\'s own /jobs/click/ link', async () => {
    for (const html of [APPLE, ASCENSION]) {
      const posting = nextData(html).props.pageProps.jobPosting;
      expect(await allowed(simplifyJobPageUrl(posting.id))).toBe(true);
      expect(await allowed(`${simplifyJobPageUrl(posting.id)}/${posting.title.replace(/ /g, '-')}`)).toBe(true);
      expect(posting.url).toContain('/jobs/click/');
      expect(await allowed(posting.url)).toBe(false);
    }
  });
});

describe('simplifyDetailBudget', () => {
  it.each([
    [undefined, 25],
    ['board', 0],
    ['detail-25', 25],
    ['detail-all', 100],
    ['unknown', 25],
    ['toString', 25],
  ])('depth %s gives %d', (depth, budget) => {
    expect(simplifyDetailBudget(depth, {})).toBe(budget);
  });

  it.each([
    ['3', 'detail-25', 3],
    ['0', 'detail-all', 0],
    ['500', 'detail-25', 25],
    [' 7 ', undefined, 7],
    ['', undefined, 25],
  ])('SIMPLIFYJOBS_MAX_DETAIL_FETCHES=%j caps depth %s at %d', (cap, depth, budget) => {
    expect(simplifyDetailBudget(depth, { SIMPLIFYJOBS_MAX_DETAIL_FETCHES: cap })).toBe(budget);
  });

  it.each(['-1', '2.5', 'many'])('ignores SIMPLIFYJOBS_MAX_DETAIL_FETCHES=%s with a warning', (cap) => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(simplifyDetailBudget('detail-25', { SIMPLIFYJOBS_MAX_DETAIL_FETCHES: cap })).toBe(25);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('SIMPLIFYJOBS_MAX_DETAIL_FETCHES'));
    warn.mockRestore();
  });
});

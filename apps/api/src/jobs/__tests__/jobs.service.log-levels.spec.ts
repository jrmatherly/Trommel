import 'reflect-metadata';
import {
  ERR_SOURCE_CIRCUIT_OPEN,
  IScraper,
  JobPostDto,
  JobResponseDto,
  ScrapeDiagnostics,
  ScraperInputDto,
  Site,
} from '@ever-jobs/models';
import { setRetirementsForTesting, type IPluginMetadata } from '@ever-jobs/plugin';
import { JobsService } from '../jobs.service';
import { SourceOutcomeLog } from '../source-log-level';

/**
 * Spec 10044 (plan 11 G2) — one log level per failure reason, a repeat window,
 * one summary line per search. Harness as `jobs.service.credentials.spec.ts`.
 */

type Outcome = { jobs?: number; diag?: ScrapeDiagnostics; throws?: Error; delayMs?: number };

/** One outcome for every call, or one per location (multi-location searches call once per location). */
function scraperFor(site: Site, outcomeOrByLocation: Outcome | Record<string, Outcome>): IScraper {
  return {
    scrape: async (input: ScraperInputDto) => {
      const outcome: Outcome =
        'jobs' in outcomeOrByLocation || 'diag' in outcomeOrByLocation || 'throws' in outcomeOrByLocation || 'delayMs' in outcomeOrByLocation
          ? (outcomeOrByLocation as Outcome)
          : (outcomeOrByLocation as Record<string, Outcome>)[input.location ?? ''];
      if (outcome.delayMs) await new Promise((r) => setTimeout(r, outcome.delayMs));
      if (outcome.throws) throw outcome.throws;
      const jobs = Array.from(
        { length: outcome.jobs ?? 0 },
        (_, i) => new JobPostDto({ id: `${site}-${i}`, title: 'Engineer', companyName: 'Co', jobUrl: `https://example.com/${site}/${i}` }),
      );
      return new JobResponseDto(jobs, outcome.diag);
    },
  };
}

type Logger = Record<'log' | 'warn' | 'error' | 'debug', jest.Mock>;
/** `logger` is private on `JobsService`, so an intersection with it would be `never`. */
type TestService = Pick<JobsService, 'searchJobsWithDiagnostics'> & { logger: Logger };

function createService(
  sources: Array<[Site, Outcome | Record<string, Outcome>]>,
  settings: Record<string, unknown> = {},
): TestService {
  const service: any = Object.create(JobsService.prototype);
  service.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const bySite = new Map(sources.map(([site, outcome]) => [site, scraperFor(site, outcome)]));
  const metas: IPluginMetadata[] = sources.map(([site]) => ({ site, name: site, category: 'job-board' }));
  service.registry = {
    size: bySite.size,
    siteForDomain: () => undefined,
    getScraper: (site: Site) => bySite.get(site),
    listSiteKeys: () => [...bySite.keys()],
    listAtsSites: () => [],
    listSources: () => metas,
  };
  service.configService = {
    get: (key: string, def?: unknown) => {
      if (key in settings) return settings[key];
      if (key === 'retry') return { defaultRetries: 0, defaultDelayMs: 0, defaultBackoff: 'linear', perSource: {} };
      if (key === 'search.concurrency') return 4;
      if (key === 'search.deadlineMs') return 0;
      return def;
    },
  };
  service.metrics = {
    scraperDuration: { startTimer: () => () => undefined },
    scraperRequestsTotal: { inc: jest.fn() },
  };
  return service;
}

const lines = (logger: Logger, level: keyof Logger): string[] => logger[level].mock.calls.map(([m]) => String(m));
const search = (service: TestService, sites: Site[]) =>
  service.searchJobsWithDiagnostics(new ScraperInputDto({ siteType: sites, searchTerm: 'engineer' }));

/** The level each reason's `<site>: <reason>` line is logged at (spec §3.1). */
const CASES: Array<[string, Outcome, 'debug' | 'warn' | 'error']> = [
  ['ok', { jobs: 2 }, 'debug'],
  ['empty', { jobs: 0 }, 'debug'],
  ['circuit_open (thrown)', { throws: Object.assign(new Error('circuit open'), { code: ERR_SOURCE_CIRCUIT_OPEN }) }, 'debug'],
  ['not_registered (named)', { diag: new ScrapeDiagnostics('not_registered', 'retired (Q-999)') }, 'debug'],
  ['not_registered (wiring)', { diag: new ScrapeDiagnostics('not_registered', 'backend lever not registered') }, 'error'],
  ['robots_disallowed', { diag: new ScrapeDiagnostics('robots_disallowed', 'robots.txt disallows /jobs') }, 'warn'],
  ['robots_unreachable', { diag: new ScrapeDiagnostics('robots_unreachable', 'robots.txt 503') }, 'warn'],
  ['blocked', { throws: new Error('Request failed with status code 403') }, 'warn'],
  ['rate_limited', { diag: new ScrapeDiagnostics('rate_limited', 'crawl queue timeout: no slot') }, 'warn'],
  ['fetch_error 429', { diag: new ScrapeDiagnostics('fetch_error', 'HTTP 429 Too Many Requests') }, 'warn'],
  ['timeout', { throws: new Error('timeout of 15000ms exceeded') }, 'warn'],
  ['partial', { jobs: 3, diag: new ScrapeDiagnostics('fetch_error', 'page 2 failed with 503') }, 'warn'],
  ['partial with a 503 detail', { jobs: 3, diag: new ScrapeDiagnostics('fetch_error', 'HTTP 503 on page 2') }, 'warn'],
  ['partial with a 429 detail', { jobs: 3, diag: new ScrapeDiagnostics('fetch_error', 'HTTP 429 on page 2') }, 'warn'],
  ['browser_unavailable', { diag: new ScrapeDiagnostics('browser_unavailable', 'Browser unavailable') }, 'warn'],
  ['fetch_error 503', { throws: new Error('Request failed with status code 503') }, 'error'],
  ['bad_input', { diag: new ScrapeDiagnostics('bad_input', 'HTTP 404 Not Found') }, 'error'],
  // Spec 10050 — a caller's missing input is not the operator's to fix.
  ['bad_input (caller input)', { diag: new ScrapeDiagnostics('bad_input', 'companyUrl required') }, 'warn'],
  ['unknown', { throws: new TypeError("Cannot read properties of undefined (reading 'title')") }, 'error'],
];

describe('JobsService — one log level per failure reason (Spec 10044)', () => {
  // Spec 10049 — no board is retired now, so the named detail is a fixture retirement's.
  beforeEach(() => setRetirementsForTesting({ [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' } }));
  afterEach(() => setRetirementsForTesting());

  it.each(CASES)('%s logs its row line at %s', async (_name, outcome, level) => {
    const service = createService([[Site.DICE, outcome]], { logRepeatMinutes: 0 });
    const out = await search(service, [Site.DICE]);
    const reason = out.perSource[0].reason;
    const rowLine = (m: string) => m.startsWith(`${Site.DICE}: ${reason}`);

    for (const other of ['warn', 'error'] as const) {
      if (other !== level) expect(lines(service.logger, other)).toEqual([]);
    }
    if (level !== 'debug') {
      expect(lines(service.logger, level).filter(rowLine)).toHaveLength(1);
    }
  });

  it('writes the detail after the reason', async () => {
    const service = createService([[Site.DICE, { throws: new Error('Request failed with status code 503') }]]);
    await search(service, [Site.DICE]);
    expect(lines(service.logger, 'error')).toEqual([`${Site.DICE}: fetch_error - Request failed with status code 503`]);
  });

  it('logs a repeat of the same (site, reason) within the window at debug', async () => {
    const service = createService([[Site.DICE, { throws: new Error('Request failed with status code 403') }]]);
    await search(service, [Site.DICE]);
    await search(service, [Site.DICE]);
    expect(lines(service.logger, 'warn')).toHaveLength(1);
    expect(lines(service.logger, 'debug').filter((m) => m.startsWith(`${Site.DICE}: blocked`))).toHaveLength(1);
  });

  it('logs every repeat at its level when the window is 0', async () => {
    const service = createService([[Site.DICE, { throws: new Error('Request failed with status code 403') }]], {
      logRepeatMinutes: 0,
    });
    await search(service, [Site.DICE]);
    await search(service, [Site.DICE]);
    expect(lines(service.logger, 'warn')).toHaveLength(2);
  });

  it('logs no row line above debug for a source the deadline stopped', async () => {
    const service = createService(
      [
        [Site.DICE, { jobs: 1, delayMs: 200 }],
        [Site.LINKEDIN, { jobs: 1 }],
      ],
      { 'search.deadlineMs': 50, 'search.concurrency': 1 },
    );
    const out = await search(service, [Site.DICE, Site.LINKEDIN]);
    expect(out.completeness.stopReason).toBe('deadline');
    const rowLines = [...lines(service.logger, 'warn'), ...lines(service.logger, 'error')].filter(
      (m) => m.startsWith(`${Site.DICE}:`) || m.startsWith(`${Site.LINKEDIN}:`),
    );
    expect(rowLines).toEqual([]);
  });

  it('keeps the level of a location that failed when a later location of the source was cut', async () => {
    const service = createService(
      [[Site.DICE, { NYC: { throws: new TypeError('x is undefined') }, Austin: { jobs: 1, delayMs: 200 } }]],
      { 'search.deadlineMs': 50, logRepeatMinutes: 0 },
    );
    const out = await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.DICE], searchTerm: 'engineer', locations: ['NYC', 'Austin'] }),
    );
    expect(out.completeness.stopReason).toBe('deadline');
    expect(lines(service.logger, 'error')).toEqual([`${Site.DICE}: unknown @ NYC - x is undefined`]);
    expect(lines(service.logger, 'warn').filter((m) => m.startsWith(`${Site.DICE}:`))).toEqual([]);
    expect(lines(service.logger, 'log').find((m) => m.startsWith('Search outcome:'))).toContain(`act on: ${Site.DICE} (unknown)`);
  });

  it('logs one summary line per search, counts by reason and the sites to act on', async () => {
    const service = createService([
      [Site.DICE, { throws: new Error('Request failed with status code 403') }],
      [Site.LINKEDIN, { jobs: 2 }],
      [Site.INDEED, { jobs: 1 }],
      [Site.GLASSDOOR, { jobs: 0 }],
      [Site.ZIP_RECRUITER, { throws: new TypeError('x is undefined') }],
    ]);
    await search(service, [Site.DICE, Site.LINKEDIN, Site.INDEED, Site.GLASSDOOR, Site.ZIP_RECRUITER]);
    const summaries = lines(service.logger, 'log').filter((m) => m.startsWith('Search outcome:'));
    expect(summaries).toEqual([
      `Search outcome: 5 rows - ok 2, blocked 1, empty 1, unknown 1; act on: ${Site.DICE} (blocked), ${Site.ZIP_RECRUITER} (unknown)`,
    ]);
  });

  it('leaves a caller-input row out of the sites to act on (Spec 10050)', async () => {
    const service = createService([
      [Site.DICE, { diag: new ScrapeDiagnostics('bad_input', 'companyUrl required') }],
      [Site.LINKEDIN, { throws: new Error('Request failed with status code 403') }],
    ]);
    await search(service, [Site.DICE, Site.LINKEDIN]);
    const summary = lines(service.logger, 'log').find((m) => m.startsWith('Search outcome:'))!;
    expect(summary).toContain(`act on: ${Site.LINKEDIN} (blocked)`);
    expect(summary).not.toContain(`${Site.DICE} (bad_input)`);
  });

  it('caps the sites to act on at 10', async () => {
    const sites = [
      Site.DICE, Site.LINKEDIN, Site.INDEED, Site.GLASSDOOR, Site.ZIP_RECRUITER, Site.REMOTIVE,
      Site.HIMALAYAS, Site.JOBICY, Site.ARBEITNOW, Site.WEWORKREMOTELY, Site.BUILTIN, Site.NODESK,
    ];
    const service = createService(sites.map((s) => [s, { throws: new Error('Request failed with status code 503') }]));
    await search(service, sites);
    const summary = lines(service.logger, 'log').find((m) => m.startsWith('Search outcome:'))!;
    expect(summary).toContain('fetch_error 12; act on: ');
    expect(summary.split('(fetch_error)')).toHaveLength(11);
    expect(summary.endsWith(' +2 more')).toBe(true);
  });

  it('logs the per-source start and found lines at debug, and the catch lines below warn', async () => {
    const service = createService(
      [
        [Site.DICE, { jobs: 2 }],
        [Site.LINKEDIN, { throws: new Error('Request failed with status code 503') }],
      ],
      { logRepeatMinutes: 0 },
    );
    await search(service, [Site.DICE, Site.LINKEDIN]);
    const debug = lines(service.logger, 'debug');
    expect(debug.some((m) => m.startsWith(`Starting search for ${Site.DICE}`))).toBe(true);
    expect(debug).toContain(`${Site.DICE}: found 2 jobs`);
    expect(debug).toContain(`${Site.LINKEDIN} search failed: Request failed with status code 503`);
    const info = lines(service.logger, 'log');
    expect(info.some((m) => m.startsWith('Starting search for') || / found \d+ jobs$/.test(m))).toBe(false);
    expect(lines(service.logger, 'error')).toEqual([`${Site.LINKEDIN}: fetch_error - Request failed with status code 503`]);
  });
});

describe('Log lines by level for one search (Spec 10044 §4 measurement)', () => {
  it('six mocked sources: two ok, one empty, one 403, one 503, one parser error', async () => {
    const service = createService([
      [Site.DICE, { jobs: 2 }],
      [Site.LINKEDIN, { jobs: 1 }],
      [Site.INDEED, { jobs: 0 }],
      [Site.GLASSDOOR, { throws: new Error('Request failed with status code 403') }],
      [Site.ZIP_RECRUITER, { throws: new Error('Request failed with status code 503') }],
      [Site.REMOTIVE, { throws: new TypeError("Cannot read properties of undefined (reading 'title')") }],
    ]);
    await search(service, [Site.DICE, Site.LINKEDIN, Site.INDEED, Site.GLASSDOOR, Site.ZIP_RECRUITER, Site.REMOTIVE]);
    const counts = Object.fromEntries(
      (['error', 'warn', 'log', 'debug'] as const).map((level) => [level, service.logger[level].mock.calls.length]),
    );
    // Before (5cb50e5b5): recorded in spec §6.
    expect(counts).toEqual({ error: 2, warn: 1, log: 3, debug: 12 });
  });
});

describe('SourceOutcomeLog repeat window (Spec 10044 §3.3)', () => {
  it('logs at the level again once the window has passed', () => {
    let now = 0;
    const log = new SourceOutcomeLog(60, () => now);
    const row = { site: 'dice', count: 0, reason: 'blocked' as const };
    expect(log.levelFor(row, false)).toBe('warn');
    now = 59 * 60_000;
    expect(log.levelFor(row, false)).toBe('debug');
    now = 60 * 60_000;
    expect(log.levelFor(row, false)).toBe('warn');
    expect(log.levelFor({ ...row, site: 'linkedin' }, false)).toBe('warn');
    expect(log.levelFor({ ...row, reason: 'timeout' }, false)).toBe('warn');
  });

  it('does not let a 429 warn hide a later 5xx error from the same site', () => {
    const log = new SourceOutcomeLog(60, () => 0);
    expect(log.levelFor({ site: 'dice', reason: 'fetch_error', detail: 'HTTP 429 Too Many Requests' }, false)).toBe('warn');
    expect(log.levelFor({ site: 'dice', reason: 'fetch_error', detail: 'HTTP 503 Service Unavailable' }, false)).toBe('error');
    expect(log.levelFor({ site: 'dice', reason: 'fetch_error', detail: 'HTTP 502 Bad Gateway' }, false)).toBe('debug');
  });

  it('logs a not-attempted location at debug after the source refused an earlier one', async () => {
    const service = createService(
      [[Site.DICE, { NYC: { throws: new Error('Request failed with status code 429') }, Austin: { jobs: 1 } }]],
      { logRepeatMinutes: 0 },
    );
    await service.searchJobsWithDiagnostics(
      new ScraperInputDto({ siteType: [Site.DICE], searchTerm: 'engineer', locations: ['NYC', 'Austin'] }),
    );
    expect(lines(service.logger, 'error')).toEqual([]);
    expect(lines(service.logger, 'warn').filter((m) => m.startsWith(`${Site.DICE}: fetch_error`))).toEqual([
      `${Site.DICE}: fetch_error @ NYC - Request failed with status code 429`,
    ]);
  });
});

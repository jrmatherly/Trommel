import { Logger, LogLevel } from '@nestjs/common';
import { runWithScrapeContext } from '@ever-jobs/common';
import { DEFAULT_CIRCUIT_POLICY, Site } from '@ever-jobs/models';
import { CircuitBreakerService } from '@ever-jobs/plugin';
import { readLogRepeatMinutes, ScrapeAwareLogger } from '../scrape-aware-logger';

/**
 * Spec 10045 (plan 11 G3) — a plugin's `logger.error` during a scrape prints at
 * debug; outside a scrape it stays at error. The logger is installed the way
 * `NestFactory.create` installs it, and called through a plugin-style `Logger`.
 */

type Printed = { stream: 'stdout' | 'stderr'; text: string };

function install(logLevels?: LogLevel[]): Printed[] {
  const printed: Printed[] = [];
  for (const stream of ['stdout', 'stderr'] as const) {
    jest.spyOn(process[stream], 'write').mockImplementation((chunk: unknown) => {
      printed.push({ stream, text: String(chunk) });
      return true;
    });
  }
  Logger.overrideLogger(new ScrapeAwareLogger({ colors: false, logLevels }));
  return printed;
}

const levelOf = (text: string): string | undefined => /\s(ERROR|WARN|LOG|DEBUG|VERBOSE|FATAL)\s/.exec(text)?.[1];
const linesWith = (printed: Printed[], needle: string): Printed[] => printed.filter((p) => p.text.includes(needle));

describe('ScrapeAwareLogger (Spec 10045)', () => {
  const plugin = new Logger('JoobleService');

  afterEach(() => {
    jest.restoreAllMocks();
    Logger.overrideLogger(new Logger());
  });

  it('prints a plugin error at debug inside a scrape and at error outside one', async () => {
    const printed = install();

    await runWithScrapeContext({ site: 'jooble' }, async () => {
      await Promise.resolve();
      plugin.error('Jooble scrape error: slot not granted');
    });
    plugin.error('boot failed');

    const inside = linesWith(printed, 'Jooble scrape error');
    expect(inside.map((p) => levelOf(p.text))).toEqual(['DEBUG']);
    expect(inside[0].text).toContain('[JoobleService]');
    expect(linesWith(printed, 'boot failed').map((p) => levelOf(p.text))).toEqual(['ERROR']);
  });

  it('does not leak the scrape context into a concurrent call outside it', async () => {
    const printed = install();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));

    const inside = runWithScrapeContext({ site: 'dice' }, async () => {
      await gate;
      await new Promise((r) => setTimeout(r, 1));
      plugin.error('inside after await');
    });
    const outside = (async () => {
      await new Promise((r) => setTimeout(r, 1));
      plugin.error('outside meanwhile');
      release();
    })();
    await Promise.all([inside, outside]);

    expect(linesWith(printed, 'inside after await').map((p) => levelOf(p.text))).toEqual(['DEBUG']);
    expect(linesWith(printed, 'outside meanwhile').map((p) => levelOf(p.text))).toEqual(['ERROR']);
  });

  it('prints error(msg) without a stray undefined, and error(msg, stack) with its stack', () => {
    const printed = install();
    const stack = 'Error: boom\n    at scrape (plugin.ts:1:1)';

    runWithScrapeContext({ site: 'dice' }, () => {
      plugin.error('plain message');
      plugin.error('with a stack', stack);
    });

    const text = printed.map((p) => p.text).join('');
    expect(text).not.toContain('undefined');
    expect(linesWith(printed, 'plain message').map((p) => levelOf(p.text))).toEqual(['DEBUG']);
    expect(linesWith(printed, 'with a stack').map((p) => levelOf(p.text))).toEqual(['DEBUG']);
    expect(text).toContain('at scrape (plugin.ts:1:1)');
    // The demoted line's stack stays on the line's stream, so a collector does not read it as an error.
    expect(printed.filter((p) => p.text.includes('at scrape (plugin.ts:1:1)')).map((p) => p.stream)).toEqual(['stdout']);
  });

  it('prints nothing for a demoted call when debug is off', () => {
    const printed = install(['fatal', 'error', 'warn', 'log']);

    runWithScrapeContext({ site: 'dice' }, () => plugin.error('hidden', 'Error: x\n    at y (z.ts:1:1)'));
    plugin.error('shown');

    expect(linesWith(printed, 'hidden')).toEqual([]);
    expect(linesWith(printed, 'at y (z.ts')).toEqual([]);
    expect(linesWith(printed, 'shown').map((p) => levelOf(p.text))).toEqual(['ERROR']);
  });

  it('keeps the stack of a demoted call in JSON mode', () => {
    const printed: string[] = [];
    jest.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => (printed.push(String(chunk)), true));
    jest.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => (printed.push(String(chunk)), true));
    Logger.overrideLogger(new ScrapeAwareLogger({ json: true }));

    runWithScrapeContext({ site: 'dice' }, () => plugin.error('json demoted', 'Error: boom\n    at scrape (plugin.ts:1:1)'));

    const entry = JSON.parse(printed.find((line) => line.includes('json demoted'))!);
    expect(entry).toEqual(expect.objectContaining({ level: 'debug', message: 'json demoted', context: 'JoobleService' }));
    expect(String(entry.stack)).toContain('at scrape (plugin.ts:1:1)');
  });

  it('keeps a scrape context without a site at error', () => {
    const printed = install();
    runWithScrapeContext({}, () => plugin.error('no site'));
    expect(linesWith(printed, 'no site').map((p) => levelOf(p.text))).toEqual(['ERROR']);
  });
});

/**
 * Spec 10051 (plan 12 W1) — a plugin's warn during a scrape prints at warn once
 * per (site, context, message) and window; repeats inside the window at debug.
 */
describe('ScrapeAwareLogger warn repeat window (Spec 10051)', () => {
  const plugin = new Logger('HimalayasService');
  const other = new Logger('GlassdoorService');
  let clock = 0;

  function installWindow(minutes: number, maxKeys?: number): Printed[] {
    const printed: Printed[] = [];
    for (const stream of ['stdout', 'stderr'] as const) {
      jest.spyOn(process[stream], 'write').mockImplementation((chunk: unknown) => {
        printed.push({ stream, text: String(chunk) });
        return true;
      });
    }
    Logger.overrideLogger(new ScrapeAwareLogger({ colors: false }, { repeatMinutes: minutes, now: () => clock, maxKeys }));
    return printed;
  }
  const levels = (printed: Printed[], needle: string) => linesWith(printed, needle).map((p) => levelOf(p.text));
  const inScrape = (site: string, fn: () => void) => runWithScrapeContext({ site }, fn);

  beforeEach(() => (clock = 0));
  afterEach(() => {
    jest.restoreAllMocks();
    Logger.overrideLogger(new Logger());
  });

  it('prints the first copy at warn and a repeat within the window at debug', () => {
    const printed = installWindow(60);
    inScrape('himalayas', () => plugin.warn('Primary API failed'));
    clock += 59 * 60_000;
    inScrape('himalayas', () => plugin.warn('Primary API failed'));
    expect(levels(printed, 'Primary API failed')).toEqual(['WARN', 'DEBUG']);
  });

  it('prints at warn again once the window has passed', () => {
    const printed = installWindow(60);
    inScrape('himalayas', () => plugin.warn('Primary API failed'));
    clock += 60 * 60_000;
    inScrape('himalayas', () => plugin.warn('Primary API failed'));
    expect(levels(printed, 'Primary API failed')).toEqual(['WARN', 'WARN']);
  });

  it('keys on the site, the context and the message', () => {
    const printed = installWindow(60);
    inScrape('himalayas', () => plugin.warn('same text'));
    inScrape('glassdoor', () => plugin.warn('same text'));
    inScrape('himalayas', () => other.warn('same text'));
    inScrape('himalayas', () => plugin.warn('other text'));
    expect(levels(printed, 'same text')).toEqual(['WARN', 'WARN', 'WARN']);
    expect(levels(printed, 'other text')).toEqual(['WARN']);
  });

  it('prints every copy at warn when the window is 0', () => {
    const printed = installWindow(0);
    inScrape('himalayas', () => plugin.warn('every time'));
    inScrape('himalayas', () => plugin.warn('every time'));
    expect(levels(printed, 'every time')).toEqual(['WARN', 'WARN']);
  });

  it('leaves a warn outside a scrape untouched', () => {
    const printed = installWindow(60);
    plugin.warn('boot warning');
    plugin.warn('boot warning');
    expect(levels(printed, 'boot warning')).toEqual(['WARN', 'WARN']);
  });

  it('keys a non-string message by its serialised text', () => {
    const printed = installWindow(60);
    inScrape('himalayas', () => plugin.warn({ status: 503 }));
    inScrape('himalayas', () => plugin.warn({ status: 503 }));
    inScrape('himalayas', () => plugin.warn({ status: 404 }));
    // Nest prints an object on lines of its own after the level's header.
    const headers = printed.map((p) => levelOf(p.text)).filter((l) => l !== undefined);
    expect(headers).toEqual(['WARN', 'DEBUG', 'WARN']);
  });

  it('evicts expired keys first at the bound, so a recent constant line stays collapsed', () => {
    const printed = installWindow(60, 3);
    inScrape('a', () => plugin.warn('old 1'));
    inScrape('a', () => plugin.warn('old 2'));
    clock += 61 * 60_000;
    inScrape('a', () => plugin.warn('constant'));
    // Full: the two expired keys go, not the constant line.
    inScrape('a', () => plugin.warn('new 1'));
    inScrape('a', () => plugin.warn('new 2'));
    inScrape('a', () => plugin.warn('constant'));
    expect(levels(printed, 'constant')).toEqual(['WARN', 'DEBUG']);
    // Full again with nothing expired: the oldest goes, which is 'new 1', since the hit moved 'constant' last.
    inScrape('a', () => plugin.warn('new 3'));
    inScrape('a', () => plugin.warn('constant'));
    expect(levels(printed, 'constant')).toEqual(['WARN', 'DEBUG', 'DEBUG']);
  });

  it('reads EVER_JOBS_LOG_REPEAT_MINUTES with Spec 10044 bounds', () => {
    expect(readLogRepeatMinutes({})).toBe(60);
    expect(readLogRepeatMinutes({ EVER_JOBS_LOG_REPEAT_MINUTES: '0' })).toBe(0);
    expect(readLogRepeatMinutes({ EVER_JOBS_LOG_REPEAT_MINUTES: '15' })).toBe(15);
    expect(readLogRepeatMinutes({ EVER_JOBS_LOG_REPEAT_MINUTES: '10081' })).toBe(60);
    expect(readLogRepeatMinutes({ EVER_JOBS_LOG_REPEAT_MINUTES: '-1' })).toBe(60);
    expect(readLogRepeatMinutes({ EVER_JOBS_LOG_REPEAT_MINUTES: 'soon' })).toBe(60);
  });
});

/**
 * Spec 10057 (plan 13 W4) — the circuit breaker's `half-open → open (probe failure)`
 * warn goes through the warn window; a trip (`closed → open`), `forceOpen` and the
 * `MAX_SITES` error print every time.
 */
describe('ScrapeAwareLogger and the circuit breaker (Spec 10057)', () => {
  let clock = 0;
  let breakerClock = 0;
  let breaker: CircuitBreakerService;

  function installWindow(minutes: number): Printed[] {
    const printed: Printed[] = [];
    for (const stream of ['stdout', 'stderr'] as const) {
      jest.spyOn(process[stream], 'write').mockImplementation((chunk: unknown) => {
        printed.push({ stream, text: String(chunk) });
        return true;
      });
    }
    Logger.overrideLogger(new ScrapeAwareLogger({ colors: false }, { repeatMinutes: minutes, now: () => clock }));
    return printed;
  }
  const levels = (printed: Printed[], needle: string) => linesWith(printed, needle).map((p) => levelOf(p.text));
  const ok = async () => 'ok';
  const fail = async () => {
    throw new Error('boom');
  };

  async function trip(site: Site): Promise<void> {
    for (let i = 0; i < DEFAULT_CIRCUIT_POLICY.failureThreshold; i++) {
      await expect(breaker.exec(site, fail)).rejects.toThrow('boom');
    }
  }
  async function failProbe(site: Site): Promise<void> {
    breakerClock += DEFAULT_CIRCUIT_POLICY.cooldownMs;
    await expect(breaker.exec(site, fail)).rejects.toThrow('boom');
  }

  beforeEach(() => {
    clock = 0;
    breakerClock = 1_000_000;
    breaker = new CircuitBreakerService();
    breaker.setClock(() => breakerClock);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    Logger.overrideLogger(new Logger());
  });

  it('prints a repeated failed probe on one site once at warn, then at debug', async () => {
    const printed = installWindow(60);
    await trip(Site.GLASSDOOR);
    await failProbe(Site.GLASSDOOR);
    clock += 15 * 60_000;
    await failProbe(Site.GLASSDOOR);
    expect(levels(printed, 'half-open → open (probe failure)')).toEqual(['WARN', 'DEBUG']);
  });

  it('prints a failed probe on a different site at warn', async () => {
    const printed = installWindow(60);
    await trip(Site.GLASSDOOR);
    await trip(Site.INDEED);
    await failProbe(Site.GLASSDOOR);
    await failProbe(Site.INDEED);
    expect(levels(printed, 'half-open → open (probe failure)')).toEqual(['WARN', 'WARN']);
  });

  it('prints every failed probe at warn when the window is 0', async () => {
    const printed = installWindow(0);
    await trip(Site.GLASSDOOR);
    await failProbe(Site.GLASSDOOR);
    await failProbe(Site.GLASSDOOR);
    expect(levels(printed, 'half-open → open (probe failure)')).toEqual(['WARN', 'WARN']);
  });

  it('prints a second trip inside the window at warn', async () => {
    const printed = installWindow(60);
    await trip(Site.GLASSDOOR);
    breakerClock += DEFAULT_CIRCUIT_POLICY.cooldownMs;
    await breaker.exec(Site.GLASSDOOR, ok);
    await trip(Site.GLASSDOOR);
    expect(levels(printed, 'closed → open')).toEqual(['WARN', 'WARN']);
  });

  it('prints forceOpen and the MAX_SITES error every time', () => {
    const printed = installWindow(60);
    breaker.forceOpen(Site.GLASSDOOR);
    breaker.forceOpen(Site.GLASSDOOR);
    breaker.setMaxSites(1);
    breaker.state(Site.INDEED);
    breaker.state(Site.INDEED);
    expect(levels(printed, 'forceOpen')).toEqual(['WARN', 'WARN']);
    expect(levels(printed, 'MAX_SITES')).toEqual(['ERROR', 'ERROR']);
  });
});

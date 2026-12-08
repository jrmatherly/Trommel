import { Logger, LogLevel } from '@nestjs/common';
import { runWithScrapeContext } from '@ever-jobs/common';
import { ScrapeAwareLogger } from '../scrape-aware-logger';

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

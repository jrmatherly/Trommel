import {
  DETAIL_DEADLINE_MARGIN_MS,
  detailTimeBudgetMs,
  runWithScrapeContext,
} from '../src/http/crawl/scrape-context';

/** Spec 10024 §2.2 — a detail phase's budget, cut to the search deadline in scope. */
describe('detailTimeBudgetMs (Spec 10024)', () => {
  const NOW = 1_000_000;

  it('keeps a 5 s margin by default', () => {
    expect(DETAIL_DEADLINE_MARGIN_MS).toBe(5_000);
  });

  it('gives maxMs with no scrape context', () => {
    expect(detailTimeBudgetMs(45_000, undefined, NOW)).toBe(45_000);
  });

  it('gives maxMs when the context has no deadline, or an infinite one', () => {
    expect(runWithScrapeContext({ site: 'dice' }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(45_000);
    expect(
      runWithScrapeContext({ deadlineAt: Number.POSITIVE_INFINITY }, () => detailTimeBudgetMs(45_000, undefined, NOW)),
    ).toBe(45_000);
  });

  it('gives the remaining time minus the margin when that is smaller', () => {
    expect(runWithScrapeContext({ deadlineAt: NOW + 30_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(
      25_000,
    );
  });

  it('gives maxMs when the deadline is further away', () => {
    expect(runWithScrapeContext({ deadlineAt: NOW + 120_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(
      45_000,
    );
  });

  it('is never below 0: a passed deadline, or one inside the margin', () => {
    expect(runWithScrapeContext({ deadlineAt: NOW - 1_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(0);
    expect(runWithScrapeContext({ deadlineAt: NOW + 4_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(0);
    expect(runWithScrapeContext({ deadlineAt: NOW + 5_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(0);
  });

  it('takes a custom margin', () => {
    expect(runWithScrapeContext({ deadlineAt: NOW + 30_000 }, () => detailTimeBudgetMs(45_000, 10_000, NOW))).toBe(
      20_000,
    );
  });

  it('reads Date.now() when no clock is passed', () => {
    const spy = jest.spyOn(Date, 'now').mockReturnValue(NOW);
    try {
      expect(runWithScrapeContext({ deadlineAt: NOW + 30_000 }, () => detailTimeBudgetMs(45_000))).toBe(25_000);
    } finally {
      spy.mockRestore();
    }
  });

  it('a nested context inherits the deadline; one that sets its own replaces it', () => {
    runWithScrapeContext({ deadlineAt: NOW + 30_000 }, () => {
      expect(runWithScrapeContext({ site: 'dice' }, () => detailTimeBudgetMs(45_000, undefined, NOW))).toBe(25_000);
      expect(
        runWithScrapeContext({ deadlineAt: NOW + 20_000 }, () => detailTimeBudgetMs(45_000, undefined, NOW)),
      ).toBe(15_000);
    });
  });
});

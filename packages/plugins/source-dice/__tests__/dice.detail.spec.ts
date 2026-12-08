import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache, extractLdJsonBlocks } from '@ever-jobs/common';
import { diceDetailBudget, looksLikeDiceChallenge, parseDiceDetail } from '../src/dice.detail';
import type { DiceApiResponse } from '../src/dice.types';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const DETAIL = fixture('detail-89a13bad.2026-12-07.html');
const CHALLENGE = fixture('challenge.synthetic.html');
const ROBOTS = fixture('robots.2026-12-07.txt');

/** The captured page with its JSON-LD description replaced. */
const withDescription = (description: string): string => {
  const posting = extractLdJsonBlocks(DETAIL)[0] as Record<string, unknown>;
  return `<html><head><script type="application/ld+json">${JSON.stringify({ ...posting, description })}</script></head></html>`;
};

describe('parseDiceDetail', () => {
  it('reads the full description HTML from the JSON-LD JobPosting', () => {
    const detail = parseDiceDetail(DETAIL);
    expect(detail?.descriptionHtml.length).toBeGreaterThan(6000);
    expect(detail?.descriptionHtml.startsWith('<img src=""><br /><br /><div')).toBe(true);
    expect(detail?.descriptionHtml).not.toContain('\\u003c');
  });

  it.each(['detail-069d7cdc.2026-12-07.html', 'detail-a055a90a.2026-12-07.html'])('reads %s too', (name) => {
    expect(parseDiceDetail(fixture(name))?.descriptionHtml.length).toBeGreaterThan(4000);
  });

  it('gives null for a challenge page and a blank description', () => {
    expect(parseDiceDetail(CHALLENGE)).toBeNull();
    expect(parseDiceDetail(withDescription(''))).toBeNull();
    expect(parseDiceDetail(withDescription('  \n '))).toBeNull();
  });

  it('caps the kept HTML at 50,000 characters', () => {
    expect(parseDiceDetail(withDescription(`<p>${'x'.repeat(60_000)}</p>`))?.descriptionHtml).toHaveLength(50_000);
  });
});

describe('job pages and robots.txt', () => {
  it('allows every captured job page', async () => {
    const guids = (JSON.parse(fixture('search-fields.2026-12-07.json')) as DiceApiResponse).data.map((j) => j.guid);
    expect(guids).toHaveLength(6);
    for (const guid of guids) {
      const decision = await new RobotsTxtCache().check(
        `https://www.dice.com/job-detail/${guid}`,
        EVER_JOBS_DEFAULT_USER_AGENT,
        'respect',
        async () => ({ status: 200, body: ROBOTS }),
      );
      expect(decision.allowed).toBe(true);
    }
  });
});

describe('diceDetailBudget', () => {
  it.each([
    [undefined, 25],
    ['board', 0],
    ['detail-25', 25],
    ['detail-all', 100],
    ['unknown', 25],
    ['toString', 25],
  ])('depth %s gives %d', (depth, budget) => {
    expect(diceDetailBudget(depth, {})).toBe(budget);
  });

  it.each([
    ['3', 'detail-25', 3],
    ['0', 'detail-all', 0],
    ['500', 'detail-25', 25],
    [' 7 ', undefined, 7],
    ['', undefined, 25],
  ])('DICE_MAX_DETAIL_FETCHES=%j caps depth %s at %d', (cap, depth, budget) => {
    expect(diceDetailBudget(depth, { DICE_MAX_DETAIL_FETCHES: cap })).toBe(budget);
  });

  it.each(['-1', '2.5', 'many'])('ignores DICE_MAX_DETAIL_FETCHES=%s with a warning', (cap) => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(diceDetailBudget('detail-25', { DICE_MAX_DETAIL_FETCHES: cap })).toBe(25);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('DICE_MAX_DETAIL_FETCHES'));
    warn.mockRestore();
  });
});

describe('looksLikeDiceChallenge', () => {
  it('flags the challenge page, not a job page or a page loading Cloudflare\'s detection script', () => {
    expect(looksLikeDiceChallenge(CHALLENGE)).toBe(true);
    expect(looksLikeDiceChallenge(DETAIL)).toBe(false);
    expect(looksLikeDiceChallenge('<html><head><script defer src=\"/cdn-cgi/challenge-platform/scripts/jsd/main.js\"></script></head><body></body></html>')).toBe(false);
  });
});

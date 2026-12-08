import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';

const mockGet = jest.fn();

jest.mock('@ever-jobs/common', () => ({
  ...(jest.requireActual('@ever-jobs/common') as object),
  createHttpClient: () => ({ get: mockGet, setHeaders: jest.fn() }),
}));

import { EVER_JOBS_DEFAULT_USER_AGENT, RobotsTxtCache } from '@ever-jobs/common';
import { JobType, ScraperInputDto } from '@ever-jobs/models';
import { DiceService, mapDiceSearchJob } from '../src/dice.service';
import type { DiceApiJob, DiceApiResponse } from '../src/dice.types';

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const FIELDS: DiceApiResponse = JSON.parse(fixture('search-fields.2026-12-07.json'));
const DEFAULTS: DiceApiResponse = JSON.parse(fixture('search-default.2026-12-07.json'));

const byGuid = (prefix: string): DiceApiJob => {
  const job = FIELDS.data.find((j) => j.guid?.startsWith(prefix));
  if (!job) throw new Error(`no job ${prefix}`);
  return job;
};

const ON_SITE = byGuid('89a13bad');
const HYBRID = byGuid('069d7cdc');
const REMOTE_ON_SITE = byGuid('a055a90a');
const ON_SITE_HYBRID = byGuid('d7c46bf3');
const NO_LIST = byGuid('43506ea5');
const CONTRACT_THIRD_PARTY = byGuid('cfda241b');

const map = (job: DiceApiJob) => {
  const mapped = mapDiceSearchJob(job);
  if (!mapped) throw new Error('not mapped');
  return mapped;
};

beforeEach(() => mockGet.mockReset());

describe('mapDiceSearchJob work mode', () => {
  it.each([
    ['["Remote"]', ['Remote'], 'Remote', true],
    ['["Hybrid"]', ['Hybrid'], 'Hybrid', false],
    ['["On-Site"]', ['On-Site'], 'On Site', false],
    ['["Remote","Hybrid"]', ['Remote', 'Hybrid'], 'Hybrid or Remote', true],
    ['["Hybrid","Remote"]', ['Hybrid', 'Remote'], 'Hybrid or Remote', true],
    ['["Remote","On-Site"]', ['Remote', 'On-Site'], undefined, true],
    ['["On-Site","Hybrid"]', ['On-Site', 'Hybrid'], undefined, false],
    ['["Remote","Hybrid","On-Site"]', ['Remote', 'Hybrid', 'On-Site'], undefined, true],
  ])('%s gives %s', (_label, workplaceTypes, workFromHomeType, isRemote) => {
    const job = map({ ...ON_SITE, workplaceTypes });
    expect(job.workFromHomeType).toBe(workFromHomeType);
    expect(job.isRemote).toBe(isRemote);
  });

  it('maps the captured lists as Dice sent them', () => {
    expect(map(ON_SITE)).toMatchObject({ workFromHomeType: 'On Site', isRemote: false });
    expect(map(HYBRID)).toMatchObject({ workFromHomeType: 'Hybrid', isRemote: false });
    expect(map(REMOTE_ON_SITE).isRemote).toBe(true);
    expect(map(REMOTE_ON_SITE).workFromHomeType).toBeUndefined();
    expect(map(ON_SITE_HYBRID).workFromHomeType).toBeUndefined();
  });

  it('without a list, falls back to the API isRemote, else the location', () => {
    expect(NO_LIST).not.toHaveProperty('workplaceTypes');
    expect(map(NO_LIST)).toMatchObject({ isRemote: false });
    expect(map(NO_LIST).workFromHomeType).toBeUndefined();
    expect(map({ ...NO_LIST, isRemote: true }).isRemote).toBe(true);
    const remoteLocation = { ...NO_LIST, isRemote: undefined, jobLocation: { displayName: 'Remote, USA' } };
    expect(map(remoteLocation).isRemote).toBe(true);
  });
});

describe('mapDiceSearchJob fields', () => {
  it('maps employmentType through the job-type resolver', () => {
    expect(map(ON_SITE).jobType).toEqual([JobType.FULL_TIME]);
    expect(map(HYBRID).jobType).toEqual([JobType.CONTRACT]);
    expect(map(CONTRACT_THIRD_PARTY).jobType).toEqual([JobType.CONTRACT]);
    expect(map(ON_SITE_HYBRID).jobType).toEqual([JobType.FULL_TIME, JobType.CONTRACT]);
    expect(map({ ...ON_SITE, employmentType: 'Third Party' }).jobType).toBeNull();
  });

  it('sends the summary as an incomplete description and no skills', () => {
    const job = map(ON_SITE);
    expect(job.description).toBe(ON_SITE.summary);
    expect(job.description).toHaveLength(500);
    expect(job.descriptionComplete).toBe(false);
    expect(job.skills).toEqual([]);
    const noSummary = map({ ...ON_SITE, summary: '  ' });
    expect(noSummary.description).toBeNull();
    expect(noSummary.descriptionComplete).toBeUndefined();
  });

  it('keys the job on id and links its page by guid', () => {
    const job = map(ON_SITE);
    expect(job.id).toBe(`dice-${ON_SITE.id}`);
    expect(job.jobUrl).toBe(`https://www.dice.com/job-detail/${ON_SITE.guid}`);
    expect(map({ ...ON_SITE, detailsPageUrl: undefined }).jobUrl).toBe(
      `https://www.dice.com/job-detail/${ON_SITE.guid}`,
    );
    expect(job.datePosted).toBe(ON_SITE.postedDate);
    expect(job.companyName).toBe(ON_SITE.companyName);
    expect(job.location?.city).toBe('Broomfield');
  });

  it('maps a job from the default field set too', () => {
    const job = map(DEFAULTS.data[0]);
    expect(job.description).toHaveLength(500);
    expect(job.workFromHomeType).toBeUndefined();
  });
});

describe('DiceService search request', () => {
  it('names every field the mapper reads, and passes robots.txt', async () => {
    mockGet.mockResolvedValue({ data: { data: FIELDS.data } });
    const result = await new DiceService().scrape(
      new ScraperInputDto({ searchTerm: 'software engineer', resultsWanted: 6, descriptionDepth: 'board' } as never),
    );
    expect(result.jobs).toHaveLength(6);

    const url = new URL(mockGet.mock.calls[0][0]);
    const fields = new Set(url.searchParams.get('fields')?.split('|'));
    const read = new Set<string>();
    const tracker = new Proxy({ ...ON_SITE }, {
      get(target, key) {
        if (typeof key === 'string') read.add(key);
        return Reflect.get(target, key);
      },
    });
    mapDiceSearchJob(tracker);
    mapDiceSearchJob(new Proxy({ ...NO_LIST }, {
      get(target, key) {
        if (typeof key === 'string') read.add(key);
        return Reflect.get(target, key);
      },
    }));
    for (const key of read) expect(fields).toContain(key);
    expect(url.toString()).toContain('fields=id%7C');

    // The search API's robots.txt answers 403 (Spec 10018 §2), which RobotsTxtCache reads as none.
    const decision = await new RobotsTxtCache().check(url.toString(), EVER_JOBS_DEFAULT_USER_AGENT, 'respect', async () => ({
      status: 403,
      body: '',
    }));
    expect(decision.allowed).toBe(true);
  });
});

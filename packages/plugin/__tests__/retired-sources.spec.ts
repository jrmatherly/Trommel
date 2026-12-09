import { Site } from '@ever-jobs/models';
import {
  DISABLED_SOURCES_ENV_VAR,
  RETIREMENTS,
  retiredDetail,
  retirementOf,
  RETIRED_SOURCES,
  isNamedUnregisteredRow,
  isRetiredSource,
  notRegisteredDetail,
  setRetirementsForTesting,
} from '@ever-jobs/plugin';

// Spec 10022 — retirement; Spec 10036 deleted the first three (Q-159); Spec 10035 retired four closed boards (Q-162),
// deleted by Spec 10042; Spec 10038 retired seven more (Q-163), deleted by Spec 10049.
describe('RETIREMENTS (Spec 10049)', () => {
  it('retires StartupJobs (Spec 10052, Q-167), elixirjobs (Spec 10054, Q-168) and larajobs (Spec 10055, Q-169) until 0.13.0', () => {
    expect(RETIREMENTS).toEqual({
      [Site.STARTUPJOBS]: { question: 'Q-167', removeIn: '0.13.0' },
      [Site.ELIXIRJOBS]: { question: 'Q-168', removeIn: '0.13.0' },
      [Site.LARAJOBS]: { question: 'Q-169', removeIn: '0.13.0' },
    });
    expect(RETIRED_SOURCES).toEqual([Site.STARTUPJOBS, Site.ELIXIRJOBS, Site.LARAJOBS]);
    expect(isRetiredSource(Site.HIMALAYAS)).toBe(false);
  });

  it('never treats an Object.prototype key as retired', () => {
    for (const key of ['constructor', 'toString', '__proto__']) {
      expect(isRetiredSource(key)).toBe(false);
      expect(retiredDetail(key)).toBeUndefined();
    }
  });

  it('setRetirementsForTesting with no argument restores the real map', () => {
    setRetirementsForTesting({ [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' } });
    expect(isRetiredSource(Site.HIMALAYAS)).toBe(true);
    setRetirementsForTesting();
    expect(isRetiredSource(Site.HIMALAYAS)).toBe(false);
    expect(notRegisteredDetail(Site.HIMALAYAS, {})).toBe('not registered');
  });
});

// The retired path, with a fixture retirement (Spec 10049).
describe('a retired source (Spec 10022, Spec 10035)', () => {
  beforeEach(() => setRetirementsForTesting({ [Site.HIMALAYAS]: { question: 'Q-999', removeIn: '99.0.0' } }));
  afterEach(() => setRetirementsForTesting());

  it('is retired with its own question and removal target', () => {
    expect(retirementOf(Site.HIMALAYAS)).toEqual({ question: 'Q-999', removeIn: '99.0.0' });
    expect(isRetiredSource('himalayas')).toBe(true);
    expect(isRetiredSource('linkedin')).toBe(false);
    expect(retiredDetail(Site.HIMALAYAS)).toBe('retired (Q-999)');
    expect(retiredDetail(Site.LINKEDIN)).toBeUndefined();
  });

  it('notRegisteredDetail says retired, disabled by env, or not registered', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt, himalayas' } as NodeJS.ProcessEnv;
    expect(notRegisteredDetail(Site.HIMALAYAS, env)).toBe('retired (Q-999)');
    expect(notRegisteredDetail(Site.BAYT, env)).toBe('disabled by EVER_JOBS_DISABLED_SOURCES');
    expect(notRegisteredDetail(Site.LINKEDIN, env)).toBe('not registered');
    expect(notRegisteredDetail(Site.LINKEDIN, {})).toBe('not registered');
  });

  it('isNamedUnregisteredRow matches every notRegisteredDetail and no plugin-reported row', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt' } as NodeJS.ProcessEnv;
    for (const site of [Site.HIMALAYAS, Site.BAYT, Site.LINKEDIN]) {
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, env) })).toBe(true);
    }
    // Spec 1680 — a delegating plugin that ran and found no backend.
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: 'Ashby source plugin is not registered' })).toBe(
      false,
    );
    expect(isNamedUnregisteredRow({ reason: 'not_registered' })).toBe(false);
    expect(isNamedUnregisteredRow({ reason: 'blocked', detail: 'retired (Q-999)' })).toBe(false);
    // A question no retirement names.
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: 'retired (Q-163)' })).toBe(false);
  });
});

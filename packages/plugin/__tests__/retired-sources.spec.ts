import { Site } from '@ever-jobs/models';
import {
  DISABLED_SOURCES_ENV_VAR,
  RETIREMENTS,
  retiredDetail,
  RETIRED_SOURCES,
  isNamedUnregisteredRow,
  isRetiredSource,
  notRegisteredDetail,
} from '@ever-jobs/plugin';

// Spec 10022 — retirement; Spec 10036 deleted the first three (Q-159); Spec 10035 retired four closed boards (Q-162), deleted by Spec 10042; Spec 10038 retired seven more (Q-163).
describe('RETIRED_SOURCES (Spec 10022)', () => {
  it('holds the boards that cannot return jobs (Spec 10038); the Q-162 boards are deleted (Spec 10042)', () => {
    expect([...RETIRED_SOURCES].sort()).toEqual(
      [
        Site.IOSDEVJOBS, Site.JOBSACUK, Site.WEB3CAREER, Site.MONSTER, Site.CAREERBUILDER,
        Site.AUTHENTICJOBS, Site.CAREERONESTOP,
      ].sort(),
    );
    expect(RETIREMENTS[Site.MONSTER]).toEqual({ question: 'Q-163', removeIn: '0.11.0' });
    expect(isRetiredSource('monster')).toBe(true);
    expect(isRetiredSource('linkedin')).toBe(false);
  });

  it('notRegisteredDetail says retired, disabled by env, or not registered', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt, monster' } as NodeJS.ProcessEnv;
    expect(notRegisteredDetail(Site.MONSTER, env)).toBe('retired (Q-163)');
    expect(notRegisteredDetail(Site.BAYT, env)).toBe('disabled by EVER_JOBS_DISABLED_SOURCES');
    expect(notRegisteredDetail(Site.LINKEDIN, env)).toBe('not registered');
    expect(notRegisteredDetail(Site.LINKEDIN, {})).toBe('not registered');
  });

  it('isNamedUnregisteredRow matches every notRegisteredDetail and no plugin-reported row', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt' } as NodeJS.ProcessEnv;
    for (const site of [Site.MONSTER, Site.BAYT, Site.LINKEDIN]) {
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, env) })).toBe(true);
    }
    // Spec 1680 — a delegating plugin that ran and found no backend.
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: 'Ashby source plugin is not registered' })).toBe(
      false,
    );
    expect(isNamedUnregisteredRow({ reason: 'not_registered' })).toBe(false);
    expect(isNamedUnregisteredRow({ reason: 'blocked', detail: 'retired (Q-163)' })).toBe(false);
  });
});

// Spec 10035 — each retired source carries its own question and removal target.
describe('RETIREMENTS (Spec 10035)', () => {
  it('gives each retired source its own detail', () => {
    expect(retiredDetail(Site.CAREERBUILDER)).toBe('retired (Q-163)');
    expect(retiredDetail(Site.LINKEDIN)).toBeUndefined();
  });

  it.each([
    Site.IOSDEVJOBS, Site.JOBSACUK, Site.WEB3CAREER, Site.MONSTER, Site.CAREERBUILDER, Site.AUTHENTICJOBS, Site.CAREERONESTOP,
  ])(
    'retires %s under Q-163 until 0.11.0',
    (site) => {
      expect(RETIREMENTS[site]).toEqual({ question: 'Q-163', removeIn: '0.11.0' });
      expect(notRegisteredDetail(site, {})).toBe('retired (Q-163)');
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, {}) })).toBe(true);
    },
  );

  it('leaves nodesk (fixed by plan 11 Phase 3) and elixirjobs (answers again) registered', () => {
    for (const site of [Site.NODESK, Site.ELIXIRJOBS]) {
      expect(isRetiredSource(site)).toBe(false);
    }
  });
});

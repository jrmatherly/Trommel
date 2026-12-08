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

// Spec 10022 — retirement; Spec 10036 deleted the first three (Q-159), Spec 10035 retired four closed boards (Q-162).
describe('RETIRED_SOURCES (Spec 10022)', () => {
  it('holds the four closed boards (Spec 10035); naukri, joinrise and echojobs are deleted (Spec 10036)', () => {
    expect([...RETIRED_SOURCES].sort()).toEqual(
      [Site.DRUPALJOBS, Site.FUNCTIONALWORKS, Site.CRUNCHBOARD, Site.ANDROIDJOBS].sort(),
    );
    expect(isRetiredSource('drupaljobs')).toBe(true);
    expect(isRetiredSource('linkedin')).toBe(false);
  });

  it('notRegisteredDetail says retired, disabled by env, or not registered', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt, drupaljobs' } as NodeJS.ProcessEnv;
    expect(notRegisteredDetail(Site.DRUPALJOBS, env)).toBe('retired (Q-162)');
    expect(notRegisteredDetail(Site.BAYT, env)).toBe('disabled by EVER_JOBS_DISABLED_SOURCES');
    expect(notRegisteredDetail(Site.LINKEDIN, env)).toBe('not registered');
    expect(notRegisteredDetail(Site.LINKEDIN, {})).toBe('not registered');
  });

  it('isNamedUnregisteredRow matches every notRegisteredDetail and no plugin-reported row', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt' } as NodeJS.ProcessEnv;
    for (const site of [Site.DRUPALJOBS, Site.BAYT, Site.LINKEDIN]) {
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, env) })).toBe(true);
    }
    // Spec 1680 — a delegating plugin that ran and found no backend.
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: 'Ashby source plugin is not registered' })).toBe(
      false,
    );
    expect(isNamedUnregisteredRow({ reason: 'not_registered' })).toBe(false);
    expect(isNamedUnregisteredRow({ reason: 'blocked', detail: 'retired (Q-162)' })).toBe(false);
  });
});

// Spec 10035 — each retired source carries its own question and removal target.
describe('RETIREMENTS (Spec 10035)', () => {
  it('gives each retired source its own detail', () => {
    expect(retiredDetail(Site.CRUNCHBOARD)).toBe('retired (Q-162)');
    expect(retiredDetail(Site.LINKEDIN)).toBeUndefined();
  });

  it.each([Site.DRUPALJOBS, Site.FUNCTIONALWORKS, Site.CRUNCHBOARD, Site.ANDROIDJOBS])(
    'retires %s under Q-162 until 0.10.0',
    (site) => {
      expect(RETIREMENTS[site]).toEqual({ question: 'Q-162', removeIn: '0.10.0' });
      expect(notRegisteredDetail(site, {})).toBe('retired (Q-162)');
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, {}) })).toBe(true);
    },
  );

  it('leaves the live boards with broken plugins registered', () => {
    for (const site of [Site.NODESK, Site.IOSDEVJOBS, Site.JOBSACUK, Site.WEB3CAREER, Site.ELIXIRJOBS]) {
      expect(isRetiredSource(site)).toBe(false);
    }
  });
});

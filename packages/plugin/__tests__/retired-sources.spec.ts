import { Site } from '@ever-jobs/models';
import {
  DISABLED_SOURCES_ENV_VAR,
  RETIREMENTS,
  retiredDetail,
  RETIRED_SOURCE_DETAIL,
  RETIRED_SOURCES,
  isNamedUnregisteredRow,
  isRetiredSource,
  notRegisteredDetail,
} from '@ever-jobs/plugin';

// Spec 10022 — Q-159 retired three sources; 0.9.0 deletes them.
describe('RETIRED_SOURCES (Spec 10022)', () => {
  it('holds naukri, joinrise and echojobs, and since Spec 10035 four closed boards', () => {
    expect([...RETIRED_SOURCES].sort()).toEqual(
      [
        Site.ECHOJOBS, Site.JOINRISE, Site.NAUKRI,
        Site.DRUPALJOBS, Site.FUNCTIONALWORKS, Site.CRUNCHBOARD, Site.ANDROIDJOBS,
      ].sort(),
    );
    expect(isRetiredSource('naukri')).toBe(true);
    expect(isRetiredSource('linkedin')).toBe(false);
  });

  it('notRegisteredDetail says retired, disabled by env, or not registered', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt, naukri' } as NodeJS.ProcessEnv;
    expect(notRegisteredDetail(Site.NAUKRI, env)).toBe(RETIRED_SOURCE_DETAIL);
    expect(RETIRED_SOURCE_DETAIL).toBe('retired (Q-159)');
    expect(notRegisteredDetail(Site.BAYT, env)).toBe('disabled by EVER_JOBS_DISABLED_SOURCES');
    expect(notRegisteredDetail(Site.LINKEDIN, env)).toBe('not registered');
    expect(notRegisteredDetail(Site.LINKEDIN, {})).toBe('not registered');
  });

  it('isNamedUnregisteredRow matches every notRegisteredDetail and no plugin-reported row', () => {
    const env = { [DISABLED_SOURCES_ENV_VAR]: 'bayt' } as NodeJS.ProcessEnv;
    for (const site of [Site.NAUKRI, Site.BAYT, Site.LINKEDIN]) {
      expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: notRegisteredDetail(site, env) })).toBe(true);
    }
    // Spec 1680 — a delegating plugin that ran and found no backend.
    expect(isNamedUnregisteredRow({ reason: 'not_registered', detail: 'Ashby source plugin is not registered' })).toBe(
      false,
    );
    expect(isNamedUnregisteredRow({ reason: 'not_registered' })).toBe(false);
    expect(isNamedUnregisteredRow({ reason: 'blocked', detail: 'retired (Q-159)' })).toBe(false);
  });
});

// Spec 10035 — each retired source carries its own question and removal target.
describe('RETIREMENTS (Spec 10035)', () => {
  it('keeps Q-159 and 0.9.0 for the first three', () => {
    expect(RETIREMENTS[Site.NAUKRI]).toEqual({ question: 'Q-159', removeIn: '0.9.0' });
    expect(retiredDetail(Site.ECHOJOBS)).toBe('retired (Q-159)');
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

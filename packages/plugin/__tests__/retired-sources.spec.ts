import { Site } from '@ever-jobs/models';
import {
  DISABLED_SOURCES_ENV_VAR,
  RETIRED_SOURCE_DETAIL,
  RETIRED_SOURCES,
  isNamedUnregisteredRow,
  isRetiredSource,
  notRegisteredDetail,
} from '@ever-jobs/plugin';

// Spec 10022 — Q-159 retired three sources; 0.9.0 deletes them.
describe('RETIRED_SOURCES (Spec 10022)', () => {
  it('holds exactly naukri, joinrise and echojobs', () => {
    expect([...RETIRED_SOURCES].sort()).toEqual([Site.ECHOJOBS, Site.JOINRISE, Site.NAUKRI].sort());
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

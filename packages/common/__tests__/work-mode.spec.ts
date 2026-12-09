import { isOnSiteValue, onSiteWorkFromHomeType, ON_SITE_WORK_FROM_HOME_TYPE } from '../src/utils/work-mode';

/** Spec 10047 (plan 11 W1) — "On Site" from an explicit on-site value, only when nothing contradicts it. */
describe('work mode — On Site (Spec 10047)', () => {
  it.each(['OnSite', 'onsite', 'ON_SITE', 'Onsite', 'On Site', 'on-site', '  onsite  '])('reads %j as on-site', (value) => {
    expect(isOnSiteValue(value)).toBe(true);
  });

  it.each(['unspecified', 'Field/Customer Site', 'Remote', 'Hybrid', 'on site only', '', null, undefined])(
    'does not read %j as on-site',
    (value) => {
      expect(isOnSiteValue(value)).toBe(false);
    },
  );

  const clean = { workFromHomeType: null, isRemote: false, title: 'Backend Engineer', locationText: 'Austin, TX' };

  it('gives On Site for an explicit value with no remote or hybrid signal', () => {
    expect(onSiteWorkFromHomeType(true, clean)).toBe(ON_SITE_WORK_FROM_HOME_TYPE);
    expect(ON_SITE_WORK_FROM_HOME_TYPE).toBe('On Site');
  });

  it.each([
    ['not explicit', false, clean, null],
    ['a derived work mode', true, { ...clean, workFromHomeType: 'Remote' }, 'Remote'],
    ['isRemote', true, { ...clean, isRemote: true }, null],
    ['remote in the title', true, { ...clean, title: 'Backend Engineer (Remote)' }, null],
    ['hybrid in the title', true, { ...clean, title: 'Hybrid Backend Engineer' }, null],
    ['remote in the location text', true, { ...clean, locationText: 'Austin, TX or Remote' }, null],
    ['a hybrid work model in the description', true, { ...clean, description: 'We follow a hybrid work model, 3 days a week in the office.' }, null],
    ['days in the office in the description', true, { ...clean, description: '<p>Expect 2 days per week in the office.</p>' }, null],
    ['a remote role in the description', true, { ...clean, description: 'This is a fully remote role.' }, null],
    ['a labelled work type in the description', true, { ...clean, description: 'Location type: Hybrid' }, null],
  ])('keeps the current value when there is %s', (_name, explicit, job, expected) => {
    expect(onSiteWorkFromHomeType(explicit as boolean, job)).toBe(expected);
  });

  it('ignores remote wording about the company, as Assay does', () => {
    expect(onSiteWorkFromHomeType(true, { ...clean, description: 'We are a remote-first company with an office in Austin.' })).toBe('On Site');
  });

  it('does not read "remote" inside another word', () => {
    expect(onSiteWorkFromHomeType(true, { ...clean, title: 'Remoteness Analyst' })).toBe('On Site');
  });
});

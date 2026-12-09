/**
 * Spec 10053 (plan 12 D2) — country names do not depend on the runtime's ICU.
 * ICU 78.3 (CI, `node:26.14.0`) and ICU 79.1 spell HM, SH and TF differently; the
 * module is loaded fresh with `Intl.DisplayNames` stubbed to each version's names.
 */

type CommonUtils = typeof import('../src/utils');

const ICU_78: Record<string, string> = {
  HM: 'Heard & McDonald Islands',
  SH: 'St. Helena',
  TF: 'French Southern Territories',
};
const ICU_79: Record<string, string> = {
  HM: 'Heard Island & McDonald Islands',
  SH: 'St. Helena, Ascension & Tristan da Cunha',
  TF: 'French Southern and Antarctic Lands',
};

/** The utils module as it loads on a runtime whose CLDR spells HM, SH and TF as `names`. */
function loadWith(names: Record<string, string>): CommonUtils {
  const Real = Intl.DisplayNames;
  class Stub extends Real {
    of(code: string): string | undefined {
      return names[code.toUpperCase()] ?? super.of(code);
    }
  }
  let utils!: CommonUtils;
  const saved = Intl.DisplayNames;
  (Intl as { DisplayNames: unknown }).DisplayNames = Stub;
  try {
    jest.isolateModules(() => {
      utils = require('../src/utils');
    });
  } finally {
    (Intl as { DisplayNames: unknown }).DisplayNames = saved;
  }
  return utils;
}

describe.each([
  ['ICU 78.3', ICU_78],
  ['ICU 79.1', ICU_79],
])('country names on %s (Spec 10053)', (_icu, names) => {
  const utils = loadWith(names);

  it('pins HM and TF to the ICU 78.3 names', () => {
    expect(utils.countryDisplayFromCode('HM')).toBe('Heard & McDonald Islands');
    expect(utils.countryDisplayFromCode('TF')).toBe('French Southern Territories');
    expect(utils.canonicalCountryName('HM')).toBe('Heard & McDonald Islands');
  });

  it.each([
    ['Heard & McDonald Islands', 'Heard & McDonald Islands'],
    ['Heard Island & McDonald Islands', 'Heard & McDonald Islands'],
    ['Heard Island and McDonald Islands', 'Heard & McDonald Islands'],
    ['French Southern Territories', 'French Southern Territories'],
    ['French Southern and Antarctic Lands', 'French Southern Territories'],
    ['St. Helena', 'St. Helena'],
    ['St. Helena, Ascension & Tristan da Cunha', 'St. Helena'],
    ['Saint Helena, Ascension and Tristan da Cunha', 'St. Helena'],
  ])('reads %s as %s', (spelling, display) => {
    expect(utils.canonicalCountryName(spelling)).toBe(display);
  });

  it('parses a label with either spelling to the same country', () => {
    const a = utils.parseLocationText('Port-aux-Français, French Southern and Antarctic Lands');
    const b = utils.parseLocationText('Port-aux-Français, French Southern Territories');
    expect(a.location?.country).toBe('French Southern Territories');
    expect(b.location?.country).toBe('French Southern Territories');
  });

  it('countryDisplayFromCode applies the parser’s display names', () => {
    expect(utils.countryDisplayFromCode('SH')).toBe('St. Helena');
    expect(utils.countryDisplayFromCode('CD')).toBe('DR Congo');
    expect(utils.countryDisplayFromCode('cg')).toBe('Republic of the Congo');
    expect(utils.countryDisplayFromCode('MM')).toBe('Myanmar');
    expect(utils.countryDisplayFromCode('FR')).toBe('France');
    expect(utils.countryDisplayFromCode('xx')).toBeNull();
    expect(utils.countryDisplayFromCode('USA')).toBeNull();
    expect(utils.countryDisplayFromCode(null)).toBeNull();
  });

  it('leaves regionNameFromCode raw', () => {
    expect(utils.regionNameFromCode('CD')).toBe('Congo - Kinshasa');
    expect(utils.regionNameFromCode('SH')).toBe(names.SH);
  });
});

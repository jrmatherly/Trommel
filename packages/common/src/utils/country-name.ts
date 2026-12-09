const REGION_CODE_RE = /^[A-Za-z]{2}$/;

/**
 * Display names for the few CLDR names that would not survive a re-parse of
 * an emitted label: ' - ' reads as a site suffix ('Congo - Kinshasa'),
 * parentheses as a qualifier ('Myanmar (Burma)') and a comma as a new part
 * (ICU 79's 'St. Helena, Ascension & Tristan da Cunha'). HM and TF keep their
 * ICU 78.3 names, which ICU 79 changed (Spec 10053), so a country has one name
 * on every runtime. Every other country is emitted exactly as CLDR spells it.
 */
export const ISO_DISPLAY_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  CD: 'DR Congo',
  CG: 'Republic of the Congo',
  HM: 'Heard & McDonald Islands',
  MM: 'Myanmar',
  SH: 'St. Helena',
  TF: 'French Southern Territories',
});

let cachedDisplayNames: Intl.DisplayNames | null | undefined;

function getRegionDisplayNames(): Intl.DisplayNames | null {
  if (cachedDisplayNames !== undefined) return cachedDisplayNames;
  try {
    cachedDisplayNames = new Intl.DisplayNames(['en'], {
      type: 'region',
      fallback: 'none',
    });
  } catch {
    cachedDisplayNames = null;
  }
  return cachedDisplayNames;
}

/**
 * Resolve an ISO-3166 alpha-2 country code (e.g. `"NL"`) to its English display
 * name (e.g. `"Netherlands"`) using the runtime's CLDR-backed
 * `Intl.DisplayNames`. Output matches the full-name convention used elsewhere
 * (e.g. `US` -> `United States`, mirroring `location-parser`).
 *
 * Uses `fallback: 'none'` so unknown codes resolve to `undefined` rather than
 * the raw code. The literal CLDR sentinel `"Unknown Region"` (returned for the
 * special `ZZ` code) and any value that round-trips unchanged are also treated
 * as unresolved. Returns `null` for anything that is not a 2-letter code or
 * cannot be resolved.
 */
export function regionNameFromCode(
  code: string | null | undefined,
): string | null {
  if (!code || !REGION_CODE_RE.test(code)) return null;
  const upper = code.toUpperCase();
  const displayNames = getRegionDisplayNames();
  if (!displayNames) return null;
  try {
    const name = displayNames.of(upper);
    if (!name || name.toUpperCase() === upper || name === 'Unknown Region') {
      return null;
    }
    return name;
  } catch {
    return null;
  }
}

/**
 * Spec 10053 — the country name to emit for an ISO alpha-2 code: the parser's
 * display name ({@link ISO_DISPLAY_OVERRIDES}), else the runtime's CLDR name.
 * Plugins that map a board's code to `country` use this, so their names match
 * the parser's on every ICU version. Returns `null` as `regionNameFromCode` does.
 */
export function countryDisplayFromCode(code: string | null | undefined): string | null {
  if (!code || !REGION_CODE_RE.test(code)) return null;
  const upper = code.toUpperCase();
  return ISO_DISPLAY_OVERRIDES[upper] ?? regionNameFromCode(upper);
}

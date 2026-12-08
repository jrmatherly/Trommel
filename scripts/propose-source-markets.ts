/**
 * propose-source-markets.ts — Spec 10033 §2.1
 *
 * Reports, for each plugin with no `SOURCE_MARKETS` tag, the countries of the
 * jobs in its JSON test fixtures and a proposal class. It writes nothing: the
 * fixtures hold three to six jobs, which misplace multinationals, so a tag is
 * the owner's decision, made from this report.
 *
 * Usage (via ts-node):
 *   ts-node --project tsconfig.base.json -r tsconfig-paths/register scripts/propose-source-markets.ts [kind]
 * `kind` limits the report to one class (few, us-only, us-and-others, one-non-us, several-non-us).
 */
import * as fs from 'fs';
import * as path from 'path';

import { parseLocationList } from '../packages/common/src/utils/location-parser';

export type ProposalKind = 'few' | 'us-only' | 'us-and-others' | 'one-non-us' | 'several-non-us';

export interface Proposal {
  kind: ProposalKind;
  /** Distinct countries, most frequent first. */
  countries: string[];
  /** Jobs that named a country. */
  jobs: number;
}

/** Fewer jobs than this with a country are too few to judge. */
const MIN_JOBS = 3;
const US = 'United States';

/** The proposal for one plugin, from the country of each of its recorded jobs. */
export function proposeMarket(jobCountries: string[]): Proposal {
  const counts = new Map<string, number>();
  for (const country of jobCountries) counts.set(country, (counts.get(country) ?? 0) + 1);
  const countries = [...counts].sort((a, b) => b[1] - a[1]).map(([country]) => country);
  const jobs = jobCountries.length;
  let kind: ProposalKind;
  if (jobs < MIN_JOBS) kind = 'few';
  else if (counts.has(US)) kind = counts.size === 1 ? 'us-only' : 'us-and-others';
  else kind = counts.size === 1 ? 'one-non-us' : 'several-non-us';
  return { kind, countries, jobs };
}

const LOCATION_KEY =
  /^(location|locations|country|countryCode|addressCountry|addressRegion|addressLocality|city|state|region|name|text|fullLocation|locationsText|allLocations|offices|primaryLocation)$/i;

/** Location-like string values in a parsed fixture. */
function locationValues(value: unknown, key = '', out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (LOCATION_KEY.test(key) && value.length < 200) out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) locationValues(item, key, out);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) locationValues(v, k, out);
  }
  return out;
}

function fixtureCountries(pluginDir: string): string[] {
  const dir = path.join(pluginDir, '__tests__', 'fixtures');
  if (!fs.existsSync(dir)) return [];
  const countries: string[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      continue;
    }
    for (const label of locationValues(parsed)) {
      for (const location of parseLocationList([label]).locations) {
        if (location.country) countries.push(location.country);
      }
    }
  }
  return countries;
}

function main(): void {
  const only = process.argv[2] as ProposalKind | undefined;
  const root = process.cwd();
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, 'scripts', '__tests__', 'fixtures', 'plugin-rules-baseline.json'), 'utf8'),
  ) as { noMarketTag?: string[] };
  const lines: string[] = [];
  const totals = new Map<ProposalKind, number>();
  for (const id of baseline.noMarketTag ?? []) {
    const proposal = proposeMarket(fixtureCountries(path.join(root, 'packages', 'plugins', id)));
    totals.set(proposal.kind, (totals.get(proposal.kind) ?? 0) + 1);
    if (only && proposal.kind !== only) continue;
    lines.push(`${id}\t${proposal.kind}\t${proposal.jobs}\t${proposal.countries.join(', ')}`);
  }
  // eslint-disable-next-line no-console
  console.log(['plugin\tkind\tjobs\tcountries', ...lines, '', ...[...totals].map(([k, n]) => `${k}: ${n}`)].join('\n'));
}

if (require.main === module) main();

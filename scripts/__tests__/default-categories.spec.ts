/**
 * Spec 10014 (Q-153 D2): `DEFAULT_SEARCH_CATEGORIES` selects exactly the old
 * default fan-out. The default is every plugin without `isAts: true`
 * (`JobsService.runSearch`), and the category filter keeps a plugin whose
 * `category` is in the set, so the two are equal when every non-ATS plugin
 * declares a default category and every ATS plugin declares `'ats'`.
 */
import { DEFAULT_SEARCH_CATEGORIES, SITE_CATEGORIES, Site } from '@ever-jobs/models';

import { pluginMetadata } from '../generate-mcp-source-ids';

describe('DEFAULT_SEARCH_CATEGORIES', () => {
  const plugins = [...pluginMetadata()].map(([site, meta]) => ({ site, ...meta }));
  const defaults: readonly string[] = DEFAULT_SEARCH_CATEGORIES;

  it('reads every site', () => {
    expect(Object.values(Site).filter((site) => !plugins.some((p) => p.site === site))).toEqual([]);
  });

  // Pinned, not derived: Assay and the MCP server keep copies of these seven, so a new category must fail here first.
  it('is the seven non-ATS categories, and every category but ats', () => {
    expect([...DEFAULT_SEARCH_CATEGORIES]).toEqual([
      'job-board', 'niche', 'regional', 'remote', 'government', 'freelance', 'company',
    ]);
    expect([...DEFAULT_SEARCH_CATEGORIES]).toEqual(SITE_CATEGORIES.filter((c) => c !== 'ats'));
  });

  it('every non-ATS plugin declares a default category', () => {
    const nonAts = plugins.filter((p) => !p.isAts);
    expect(nonAts.length).toBeGreaterThan(1500);
    expect(nonAts.filter((p) => !defaults.includes(p.category))).toEqual([]);
  });

  it('every ATS plugin declares ats', () => {
    const ats = plugins.filter((p) => p.isAts);
    expect(ats.length).toBeGreaterThan(100);
    expect(ats.filter((p) => p.category !== 'ats')).toEqual([]);
  });
});

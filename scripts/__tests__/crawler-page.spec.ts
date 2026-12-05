import * as fs from 'fs';
import * as path from 'path';

import { EVER_JOBS_DEFAULT_USER_AGENT, EVER_JOBS_UA_INFO_URL } from '@ever-jobs/common';

/** Spec 10006 §4.3: the default User-Agent links to a page for site operators that exists. */
describe('crawler information page', () => {
  const page = path.resolve(__dirname, '..', '..', 'docs', 'CRAWLER.md');

  it('exists', () => {
    expect(fs.existsSync(page)).toBe(true);
  });

  it('is where the default User-Agent points', () => {
    expect(EVER_JOBS_UA_INFO_URL).toMatch(/\/docs\/CRAWLER\.md$/);
    expect(EVER_JOBS_DEFAULT_USER_AGENT).toContain(`+${EVER_JOBS_UA_INFO_URL})`);
    expect(EVER_JOBS_DEFAULT_USER_AGENT).toMatch(/^Mozilla\/5\.0 \(compatible; Trommel\/1\.0; \+https:\/\/github\.com\/jrmatherly\/Trommel\//);
  });
});

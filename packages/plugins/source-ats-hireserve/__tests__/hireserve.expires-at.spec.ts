import 'reflect-metadata';
import { HireserveService } from '../src/hireserve.service';

/**
 * Spec 10025 — the detail page's "Closing Date" line is `expiresAt` (end of
 * that day, UTC), never `datePosted`.
 */
const TARGET = { origin: 'https://university.hireserve-projects.com', siteId: '7', tenant: 'university' };
const ITEM = { id: '1001', slug: 'business-analyst', url: `${TARGET.origin}/vacancy/business-analyst/1001`, title: 'Business Analyst' };

function map(detailHtml: string) {
  const service = new HireserveService() as any;
  const detail = service.parseDetail(detailHtml);
  return service.processJob(service.normaliseJob(ITEM, detail, TARGET), TARGET);
}

describe('Hireserve closing date (Spec 10025)', () => {
  it('sends the closing date as expiresAt and datePosted null', () => {
    const job = map('<html><body><h1>Business Analyst</h1><p>Location: Oxford</p><p>Closing Date: 2027-01-15</p></body></html>');

    expect(job.expiresAt).toBe('2027-01-15T23:59:59.999Z');
    expect(job.datePosted).toBeNull();
  });

  it('sends neither without a closing date', () => {
    const job = map('<html><body><h1>Business Analyst</h1><p>Location: Oxford</p></body></html>');

    expect(job.datePosted).toBeNull();
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });
});

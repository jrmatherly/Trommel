import 'reflect-metadata';
import { VarbiService } from '../src/varbi.service';

/**
 * Spec 10025 — the list page's "ends" cell is the application deadline, so it
 * is `expiresAt` (end of that day, UTC), never `datePosted`.
 */
const HOST = 'https://kth.varbi.com';

const row = (id: string, title: string, ends: string): string => `
  <tr>
    <td class="pos-title"><a href="/en/what:job/jobID:${id}/">${title}</a></td>
    <td class="pos-town"><a href="#">Stockholm</a></td>
    <td class="pos-subcompany">School of Engineering</td>
    <td class="pos-ends">${ends}</td>
  </tr>`;

function mapListing(html: string) {
  const service = new VarbiService() as any;
  const listing = service.parseListing(`<table>${html}</table>`, HOST);
  return listing.jobs.map((job: unknown) => service.processJob(job, 'KTH'));
}

describe('Varbi closing date (Spec 10025)', () => {
  it('sends the ends cell as expiresAt and datePosted null', () => {
    const [job] = mapListing(row('123', 'Postdoc in Robotics', '2027-01-15'));

    expect(job.expiresAt).toBe('2027-01-15T23:59:59.999Z');
    expect(job.datePosted).toBeNull();
  });

  it('sends neither without an ends date', () => {
    const [job] = mapListing(row('124', 'Lecturer', ''));

    expect(job.datePosted).toBeNull();
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });
});

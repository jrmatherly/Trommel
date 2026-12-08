import 'reflect-metadata';
import { AppliedService } from '../src/applied.service';

/**
 * Spec 10025 — Applied job pages show the application closing date, not the
 * posting date, so it is `expiresAt` (end of that day, UTC), never `datePosted`.
 */
const LINK = { jobSlug: 'cuxl7vasjy', jobUrl: 'https://app.beapplied.com/apply/cuxl7vasjy', title: 'Policy Officer' };

function map(pageHtml: string) {
  const service = new AppliedService() as any;
  const detail = service.parseJobDetailPage(pageHtml);
  return service.buildJobPost(LINK, detail, 'Example Charity', undefined, new Set<string>());
}

describe('Applied closing date (Spec 10025)', () => {
  it('sends the closing date as expiresAt and datePosted null', () => {
    const job = map('<html><body><h1>Policy Officer</h1><p>Example Charity</p><p>Closes 11:59pm, 7th Jun 2027 BST</p></body></html>');

    expect(job.expiresAt).toBe('2027-06-07T23:59:59.999Z');
    expect(job.datePosted).toBeNull();
  });

  // Review M1: the day is built from the text, never from the host's local midnight.
  it.each([
    ['Closes 11:59pm, 7th Jun 2027 BST', '2027-06-07T23:59:59.999Z'],
    ['Closes June 7, 2027', '2027-06-07T23:59:59.999Z'],
    ['Closes 2027-06-07', '2027-06-07T23:59:59.999Z'],
    ['Closes 31st December 2027', '2027-12-31T23:59:59.999Z'],
  ])('reads %p as that calendar day in any host time zone', (line, expected) => {
    const job = map(`<html><body><h1>Policy Officer</h1><p>Example Charity</p><p>${line}</p></body></html>`);

    expect(job.expiresAt).toBe(expected);
  });

  it.each([['Closes soon'], ['Closes 31st Juneuary 2027'], ['Closes 31st Feb 2027']])(
    'sends no expiresAt for %p',
    (line) => {
      const job = map(`<html><body><h1>Policy Officer</h1><p>Example Charity</p><p>${line}</p></body></html>`);

      expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
    },
  );

  it('sends neither without a closing date', () => {
    const job = map('<html><body><h1>Policy Officer</h1><p>Example Charity</p></body></html>');

    expect(job.datePosted).toBeNull();
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });
});

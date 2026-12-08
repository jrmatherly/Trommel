import 'reflect-metadata';
import { TribepadService } from '../src/tribepad.service';

/**
 * Spec 10025 — Tribepad's closing date (list chip `DD/MM/YY`, detail line
 * `DD/MM/YYYY`) is `expiresAt` (end of that day, UTC), never `datePosted`.
 */
const HOST = 'https://careers.example.tribepad.com';

function map(job: Record<string, unknown>) {
  const service = new TribepadService() as any;
  return service.mapToJobPost({ recordId: '42', title: 'Support Worker', ...job }, HOST, 'Example Trust');
}

describe('Tribepad closing date (Spec 10025)', () => {
  it('sends the detail page closing date as expiresAt and datePosted null', () => {
    const service = new TribepadService() as any;
    const detail = service.parseDetailPage(
      '<div><i class="fa fa-calendar-check"></i> Closing date: 31/01/2027</div>',
      HOST,
      '42',
    );
    const job = map({ closingDate: detail.closingDate });

    expect(job.expiresAt).toBe('2027-01-31T23:59:59.999Z');
    expect(job.datePosted).toBeNull();
  });

  it('reads the list chip DD/MM/YY the same way', () => {
    const job = map({ closingDate: '05/02/27' });

    expect(job.expiresAt).toBe('2027-02-05T23:59:59.999Z');
    expect(job.datePosted).toBeNull();
  });

  // Review M2: the fallback no longer goes through the host's time zone.
  it.each([
    ['31 January 2027', '2027-01-31T23:59:59.999Z'],
    ['2027-01-31', '2027-01-31T23:59:59.999Z'],
  ])('reads a list chip %p as that calendar day', (closingDate, expected) => {
    expect(map({ closingDate }).expiresAt).toBe(expected);
  });

  it.each([['Ongoing'], ['31/02/27']])('sends no expiresAt for %p', (closingDate) => {
    expect(Object.keys(JSON.parse(JSON.stringify(map({ closingDate }))))).not.toContain('expiresAt');
  });

  it('sends neither without a closing date', () => {
    const job = map({ closingDate: null });

    expect(job.datePosted).toBeNull();
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });
});

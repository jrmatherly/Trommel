import { JobPostDto } from '../src';

/** Spec 10025 — `expiresAt` is when the posting stops taking applications, an ISO UTC instant. */
describe('JobPostDto.expiresAt (Spec 10025)', () => {
  it('keeps the instant a plugin sets', () => {
    const job = new JobPostDto({ title: 'Engineer', jobUrl: 'https://x.test/j/1', expiresAt: '2027-02-05T23:10:14.000Z' });
    expect(job.expiresAt).toBe('2027-02-05T23:10:14.000Z');
    expect(JSON.parse(JSON.stringify(job)).expiresAt).toBe('2027-02-05T23:10:14.000Z');
  });

  it('sends no expiresAt key when the plugin does not set it', () => {
    const job = new JobPostDto({ title: 'Engineer', jobUrl: 'https://x.test/j/1' });
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('expiresAt');
  });
});

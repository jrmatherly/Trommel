import { JobPostDto } from '../src';

/** Spec 10015 — `descriptionComplete` says whether `description` is the posting's full text. */
describe('JobPostDto.descriptionComplete (Spec 10015)', () => {
  it('keeps the flag a plugin sets', () => {
    const job = new JobPostDto({ title: 'Engineer', jobUrl: 'https://x.test/j/1', description: 'x', descriptionComplete: true });
    expect(job.descriptionComplete).toBe(true);
    expect(JSON.parse(JSON.stringify(job)).descriptionComplete).toBe(true);
  });

  it('sends no descriptionComplete key when the plugin does not set it', () => {
    const job = new JobPostDto({ title: 'Engineer', jobUrl: 'https://x.test/j/1', description: 'x' });
    expect(Object.keys(JSON.parse(JSON.stringify(job)))).not.toContain('descriptionComplete');
  });
});

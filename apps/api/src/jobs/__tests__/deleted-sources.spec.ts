import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ScraperInputDto, Site } from '@ever-jobs/models';

/** Spec 10036 — naukri, joinrise and echojobs are deleted, so naming one is a 400; Spec 10042 — the four Q-162 boards too; Spec 10049 — the seven Q-163 boards too; Spec 10056 — startupjobs, elixirjobs and larajobs (Q-167 to Q-169) too. */
describe('deleted sources (Spec 10036)', () => {
  it.each([
    'naukri', 'joinrise', 'echojobs', 'drupaljobs', 'functionalworks', 'crunchboard', 'androidjobs',
    'iosdevjobs', 'jobsacuk', 'web3career', 'monster', 'careerbuilder', 'authenticjobs', 'careeronestop',
    'startupjobs', 'elixirjobs', 'larajobs',
  ])('rejects siteType [%j]', async (id) => {
    expect(Object.values(Site)).not.toContain(id);
    const errors = await validate(plainToInstance(ScraperInputDto, { siteType: [id], searchTerm: 'engineer' }));
    expect(errors.map((e) => e.property)).toContain('siteType');
  });
});

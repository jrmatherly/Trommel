import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ScraperInputDto, Site } from '@ever-jobs/models';

/** Spec 10036 — naukri, joinrise and echojobs are deleted, so naming one is a 400. */
describe('deleted sources (Spec 10036)', () => {
  it.each(['naukri', 'joinrise', 'echojobs'])('rejects siteType [%j]', async (id) => {
    expect(Object.values(Site)).not.toContain(id);
    const errors = await validate(plainToInstance(ScraperInputDto, { siteType: [id], searchTerm: 'engineer' }));
    expect(errors.map((e) => e.property)).toContain('siteType');
  });
});

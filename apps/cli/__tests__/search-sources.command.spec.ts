import 'reflect-metadata';
import { DEFAULT_SEARCH_CATEGORIES, ScraperInputDto } from '@ever-jobs/models';
import { SearchCommand } from '../src/commands/search.command';

/**
 * Spec 10014 — the API refuses a search that names no source, so `search`
 * without `--site` or `--company-slug` asks for every default source by its
 * categories.
 */

function makeSearch() {
  const jobsService = { searchJobs: jest.fn().mockResolvedValue([]) };
  const analytics = { analyze: jest.fn(), analyzeCompanies: jest.fn().mockReturnValue([]) };
  return { cmd: new SearchCommand(jobsService as any, analytics as any), jobsService };
}

async function inputFor(options: Record<string, unknown>): Promise<ScraperInputDto> {
  const { cmd, jobsService } = makeSearch();
  await cmd.run([], { searchTerm: 'engineer', ...options } as any);
  return jobsService.searchJobs.mock.calls[0][0];
}

let stdout: jest.SpyInstance;
let stderr: jest.SpyInstance;

beforeEach(() => {
  stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  stderr = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  stdout.mockRestore();
  stderr.mockRestore();
});

describe('search command — which sources it asks for', () => {
  it('names the default categories and no siteType without --site', async () => {
    const input = await inputFor({});
    expect(input.siteCategories).toEqual([...DEFAULT_SEARCH_CATEGORIES]);
    expect(input.siteType).toBeUndefined();
  });

  it('sends siteType and no categories with --site', async () => {
    const input = await inputFor({ site: ['linkedin'] });
    expect(input.siteType).toEqual(['linkedin']);
    expect(input.siteCategories).toBeUndefined();
  });

  it('sends no categories with --company-slug, which selects the ATS sources', async () => {
    const input = await inputFor({ companySlug: 'acme' });
    expect(input.companySlug).toBe('acme');
    expect(input.siteCategories).toBeUndefined();
  });
});

describe('search command — JSON on stdin', () => {
  it('passes a body that names no source through as is, so the API answers it with its 400', async () => {
    const { cmd, jobsService } = makeSearch();
    jest.spyOn(cmd as any, 'readStdin').mockResolvedValue({ searchTerm: 'engineer' });
    await cmd.run([], { stdin: true } as any);
    const input: ScraperInputDto = jobsService.searchJobs.mock.calls[0][0];
    expect(input.siteCategories).toBeUndefined();
    expect(input.siteType).toBeUndefined();
  });
});

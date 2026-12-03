import 'reflect-metadata';
import { SearchCommand } from '../src/commands/search.command';

// SEC-15: `--verbose` must not echo credential values, from the `--stdin` JSON or from flags.
describe('SearchCommand --verbose', () => {
  const secret = 's3cret-value-7f1c';
  let printed: string[];
  let spies: jest.SpyInstance[];

  beforeEach(() => {
    printed = [];
    const capture = (...args: unknown[]) => {
      printed.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      return true;
    };
    spies = [
      jest.spyOn(console, 'error').mockImplementation(capture),
      jest.spyOn(console, 'log').mockImplementation(capture),
      jest.spyOn(process.stderr, 'write').mockImplementation(capture as never),
      jest.spyOn(process.stdout, 'write').mockImplementation(capture as never),
    ];
  });
  afterEach(() => spies.forEach((s) => s.mockRestore()));

  it('cli: --verbose with --stdin does not print a credential value from the JSON', async () => {
    const jobsService = { searchJobs: jest.fn().mockResolvedValue([]) };
    const cmd = new SearchCommand(jobsService as any, { analyze: jest.fn(), analyzeCompanies: jest.fn() } as any);

    await (cmd as any).runWithJson(
      {
        searchTerm: 'engineer',
        siteType: [],
        auth: { reed: { apiKey: secret }, upwork: { tokens: [{ accessToken: secret }] } },
        proxies: [`http://user:${secret}@proxy.example.com:8080`],
      },
      { verbose: true, format: 'json' },
    );

    expect(printed.join('\n')).toContain('auth');
    expect(printed.join('\n')).not.toContain(secret);
  });

  it('cli: --verbose without --stdin does not print a credential value passed as a flag', async () => {
    const jobsService = { searchJobs: jest.fn().mockResolvedValue([]) };
    const cmd = new SearchCommand(jobsService as any, { analyze: jest.fn(), analyzeCompanies: jest.fn() } as any);

    await cmd.run([], {
      searchTerm: 'engineer',
      site: [],
      upworkAuthJson: JSON.stringify({ tokens: [{ accessToken: secret }] }),
      proxy: [`http://user:${secret}@proxy.example.com:8080`],
      verbose: true,
      format: 'json',
    } as any);

    expect(printed.join('\n')).toContain('upworkAuthJson');
    expect(printed.join('\n')).not.toContain(secret);
  });
});

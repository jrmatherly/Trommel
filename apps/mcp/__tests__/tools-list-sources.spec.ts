import { listSources } from '../src/tools';

/**
 * Spec 10005 §4.3 (Q-138): with no `query`, `list_sources` returns the curated
 * rows; with one, it searches every source id the code has, at most 50 rows.
 */
describe('listSources — query (Spec 10005)', () => {
  it('returns the curated rows, uncut, when there is no query', () => {
    // Spec 10022: naukri, joinrise and echojobs left the curated list (158 before);
    // Spec 10035: drupaljobs, functionalworks, crunchboard and androidjobs (155 before);
    // Spec 10038: the seven Q-163 boards (151 before); Spec 10049 deleted them, so the count holds;
    // Spec 10052: startupjobs (144 before); Spec 10054: elixirjobs (143 before); Spec 10055: larajobs (142 before);
    // Spec 10056 deleted those three, so the count holds.
    const result = listSources('all');
    expect(result.sources).toHaveLength(141);
    expect(result.total).toBe(141);
    expect(result.returned).toBe(141);
    expect(result.truncated).toBe(false);
    expect(result.note).toMatch(/curated/i);
  });

  it('finds the Stripe source by part of its id', () => {
    const ids = listSources('all', 'strip').sources.map((s) => s.id);
    expect(ids).toContain('stripe');
  });

  it('returns the full curated row for a curated match', () => {
    const stripe = listSources('all', 'stripe').sources.find((s) => s.id === 'stripe');
    expect(stripe).toEqual({
      name: 'Stripe',
      id: 'stripe',
      type: 'company',
      requires_company_slug: false,
      description: 'Stripe careers',
    });
  });

  it('returns id and category for a source outside the curated list', () => {
    const row = listSources('all', '3m').sources.find((s) => s.id === '3m');
    expect(row).toEqual({ id: '3m', category: 'company' });
  });

  it('matches the name of a curated row, without regard to case', () => {
    const ids = listSources('all', 'LINKEDIN').sources.map((s) => s.id);
    expect(ids).toContain('linkedin');
    expect(listSources('all', 'google jobs').sources.map((s) => s.id)).toContain('google');
  });

  it('cuts a broad query at 50 rows and says how many matched', () => {
    const result = listSources('all', 'a');
    expect(result.sources).toHaveLength(50);
    expect(result.returned).toBe(50);
    expect(result.truncated).toBe(true);
    expect(result.total).toBeGreaterThan(50);
    expect(result.note).toContain(String(result.total - 50));
  });

  it('filters by type and query together', () => {
    const result = listSources('remote', 'remote');
    expect(result.sources.length).toBeGreaterThan(0);
    for (const row of result.sources) {
      expect('type' in row ? row.type : row.category).toBe('remote');
      expect(row.id).toMatch(/remote/);
    }
    expect(listSources('ats', 'stripe').sources.map((s) => s.id)).not.toContain('stripe');
  });

  it('puts the source whose id is the query first, ahead of curated rows that contain it', () => {
    expect(listSources('all', 'fin').sources[0]).toEqual({ id: 'fin', category: 'company' });
  });

  it('finds niche and regional boards outside the curated rows under job_board', () => {
    expect(listSources('job_board', 'simplifyjobs').sources).toEqual([{ id: 'simplifyjobs', category: 'niche' }]);
    expect(listSources('job_board', 'solidjobs').sources).toEqual([{ id: 'solidjobs', category: 'regional' }]);
    expect(listSources('ats', 'simplifyjobs').sources).toEqual([]);
  });

  it('returns an empty list and says so when nothing matches', () => {
    const result = listSources('all', 'no-such-source-xyz');
    expect(result.sources).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.truncated).toBe(false);
    expect(result.note).toMatch(/no source/i);
  });
});

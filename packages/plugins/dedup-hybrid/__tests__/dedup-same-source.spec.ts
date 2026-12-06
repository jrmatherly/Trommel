import { JobPostDto, LocationDto, Site } from '@ever-jobs/models';
import { dedupKeyForJob, normalizeTitle } from '@ever-jobs/common';
import { DedupHybridService } from '../src/dedup-hybrid.service';

/**
 * Q-151 / Spec 10010 — two different postings from one board, told apart only
 * by a bracketed qualifier, are kept apart by the merge gate. `normalizeTitle`
 * still drops the brackets, so their canonical key and `dedupKey` stay shared;
 * two openings of one role with one title still merge.
 */

const NEW_YORK = new LocationDto({ city: 'New York', state: 'NY', country: 'United States' });

const PAYMENTS =
  'Join the Payments team to build the ledger, card processing and settlement services that move money for ' +
  'millions of customers. You will own reconciliation pipelines and work with finance on audit controls.';
const PLATFORM =
  'Join the Platform team to run the Kubernetes clusters, CI pipelines and developer tooling every other team ' +
  'relies on. You will own deploy safety, observability and capacity planning across regions.';

function posting(n: number, title: string, description: string, site = Site.GREENHOUSE): JobPostDto {
  return new JobPostDto({
    id: `${site}-${n}`,
    atsId: String(n),
    jobUrl: `https://boards.example.com/acme/jobs/${n}`,
    site,
    title,
    companyName: 'Acme',
    location: NEW_YORK,
    description,
  });
}

async function idsByJobId(jobs: JobPostDto[]): Promise<Map<string, string | null>> {
  const out = await new DedupHybridService().dedup(jobs);
  return new Map(jobs.map((j, i) => [String(j.id), out.assignments[i]]));
}

describe('dedup of distinct postings from one board (Q-151, Spec 10010)', () => {
  it('normalizeTitle still drops a bracketed team name, so both postings share one dedupKey', () => {
    expect(normalizeTitle('Software Engineer (Payments)')).toBe(normalizeTitle('Software Engineer (Platform)'));
    const a = posting(1, 'Software Engineer (Payments)', PAYMENTS);
    const b = posting(2, 'Software Engineer (Platform)', PLATFORM);
    expect(dedupKeyForJob(a)).toBe(dedupKeyForJob(b));
  });

  it('two postings from one board with different bracketed teams stay apart', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Software Engineer (Payments)', PAYMENTS),
      posting(2, 'Software Engineer (Platform)', PLATFORM),
    ]);
    expect(out.canonical).toHaveLength(2);
  });

  it('a qualifier on one side only keeps them apart too', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Account Manager II', PAYMENTS),
      posting(2, 'Account Manager II (Strategic)', PLATFORM),
    ]);
    expect(out.canonical).toHaveLength(2);
  });

  it('a team after a dash is kept by the key, so those postings stay apart', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Software Engineer - Payments', PAYMENTS),
      posting(2, 'Software Engineer - Platform', PLATFORM),
    ]);
    expect(out.canonical).toHaveLength(2);
  });

  it('the same posting seen twice from one board still merges', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Software Engineer (Payments)', PAYMENTS),
      posting(1, 'Software Engineer (Payments)', PAYMENTS),
    ]);
    expect(out.canonical).toHaveLength(1);
  });

  it('two openings of one role with one title still merge (Q-151: one role)', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Software Engineer', PAYMENTS),
      posting(2, 'Software Engineer', PLATFORM),
    ]);
    expect(out.canonical).toHaveLength(1);
  });

  it('a gender-marker variant from one board still merges', async () => {
    const out = await new DedupHybridService().dedup([
      posting(1, 'Ingenieur', PAYMENTS),
      posting(2, 'Ingenieur (m/w/d)', PAYMENTS),
    ]);
    expect(out.canonical).toHaveLength(1);
  });

  it('split clusters get distinct ids that do not depend on the input order', async () => {
    const a = posting(1, 'Software Engineer (Payments)', PAYMENTS);
    const b = posting(2, 'Software Engineer (Platform)', PLATFORM);
    const forward = await idsByJobId([a, b]);
    const backward = await idsByJobId([b, a]);
    expect(forward.get(String(a.id))).not.toBe(forward.get(String(b.id)));
    expect(backward.get(String(a.id))).toBe(forward.get(String(a.id)));
    expect(backward.get(String(b.id))).toBe(forward.get(String(b.id)));
  });

  it('a posting alone in a batch keeps its plain id', async () => {
    const a = posting(1, 'Software Engineer (Payments)', PAYMENTS);
    expect((await idsByJobId([a])).get(String(a.id))).toBe(dedupKeyForJob(a));
  });
});

describe('cluster ids with a posting from another source (Spec 10010 review)', () => {
  it('each posting gets the same id whichever posting comes first', async () => {
    const li = new JobPostDto({ ...posting(9, 'Software Engineer', PAYMENTS), id: 'li-9', site: Site.LINKEDIN, jobUrl: 'https://www.linkedin.com/jobs/view/9' });
    const ghP = posting(1, 'Software Engineer (Payments)', PAYMENTS);
    const ghB = posting(2, 'Software Engineer', PLATFORM);
    const a = await idsByJobId([li, ghP, ghB]);
    const b = await idsByJobId([ghB, li, ghP]);
    expect(b.get(String(ghP.id))).toBe(a.get(String(ghP.id)));
    expect(b.get(String(ghB.id))).toBe(a.get(String(ghB.id)));
  });
});

describe('a second source copying one of the siblings (Spec 10010 second review)', () => {
  const li = (n: number, title: string, description: string) =>
    new JobPostDto({ ...posting(n, title, description), id: `li-${n}`, site: Site.LINKEDIN, jobUrl: `https://www.linkedin.com/jobs/view/${n}` });
  const liP = li(11, 'Software Engineer (Payments)', PAYMENTS);
  const liB = li(12, 'Software Engineer (Platform)', PLATFORM);
  const ghP = posting(1, 'Software Engineer (Payments)', PAYMENTS);
  const ghB = posting(2, 'Software Engineer (Platform)', PLATFORM);

  /** Each cluster's set of titles, as sorted strings. */
  async function clusterTitles(jobs: JobPostDto[]): Promise<string[]> {
    const out = await new DedupHybridService().dedup(jobs);
    const byId = new Map<string, Set<string>>();
    jobs.forEach((j, i) => {
      const id = out.assignments[i]!;
      (byId.get(id) ?? byId.set(id, new Set()).get(id)!).add(j.title);
    });
    return [...byId.values()].map((s) => [...s].sort().join(' + ')).sort();
  }

  it.each([
    ['liP, ghB, ghP', [liP, ghB, ghP]],
    ['liP, liB, ghB, ghP', [liP, liB, ghB, ghP]],
    ['ghB, ghP, liP, liB', [ghB, ghP, liP, liB]],
  ])('order %s: each role is one cluster, with its own copies only', async (_label, jobs) => {
    expect(await clusterTitles(jobs)).toEqual(['Software Engineer (Payments)', 'Software Engineer (Platform)']);
  });

  it('a board that drops the qualifier still merges with the ATS posting', async () => {
    const bare = li(13, 'Software Engineer', PAYMENTS);
    expect(await clusterTitles([bare, ghP])).toEqual(['Software Engineer + Software Engineer (Payments)']);
  });
});

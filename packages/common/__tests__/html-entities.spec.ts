import { decodeHTMLStrict } from 'entities';
import { JobPostDto, LocationDto } from '@ever-jobs/models';
import { decodeHtmlEntities, normalizeJobPost, stripHtmlTags } from '@ever-jobs/common';

/** Spec 10034 — HTML entities, decoded once in short job fields. */
describe('entities under Jest (Spec 10034)', () => {
  it('loads the ESM-only package through the transform exception', () => {
    expect(decodeHTMLStrict('R&amp;D')).toBe('R&D');
  });
});

describe('normalizeJobPost decodes short fields once (Spec 10034)', () => {
  const job = (over: Partial<JobPostDto>): JobPostDto =>
    new JobPostDto({ title: 'Engineer', jobUrl: 'https://x.test/j/1', ...over });

  it('decodes a title once: &amp;lt; stays &lt;', () => {
    expect(normalizeJobPost(job({ title: 'R&amp;D &amp;lt;Lead&amp;gt;' })).title).toBe('R&D &lt;Lead&gt;');
  });

  it('keeps text that only looks like a legacy entity', () => {
    expect(normalizeJobPost(job({ title: 'Sales&copywriter' })).title).toBe('Sales&copywriter');
  });

  it('decodes named and astral entities', () => {
    expect(normalizeJobPost(job({ title: 'Caf&eacute; Lead&reg; &trade; &#128512;' })).title).toBe('Café Lead® ™ 😀');
  });

  it('decodes the company, location and office parts, and department', () => {
    const out = normalizeJobPost(
      job({
        companyName: 'Smith &amp; Sons',
        location: new LocationDto({ city: 'Montr&eacute;al', state: 'QC' }),
        locations: [new LocationDto({ city: 'Z&uuml;rich' })],
        offices: [new LocationDto({ name: 'HQ &ndash; Paris' })] as never,
        department: 'R&amp;D',
        team: 'Data &amp; AI',
        companyIndustry: 'Food &amp; Beverage',
      }),
    );
    expect(out.companyName).toBe('Smith & Sons');
    expect(out.location?.city).toBe('Montréal');
    expect(out.locations?.[0].city).toBe('Zürich');
    expect((out.offices as unknown as LocationDto[])[0].name).toBe('HQ – Paris');
    expect(out.department).toBe('R&D');
    expect(out.team).toBe('Data & AI');
    expect(out.companyIndustry).toBe('Food & Beverage');
  });

  it('leaves the description alone', () => {
    expect(normalizeJobPost(job({ description: 'A &amp; B' })).description).toBe('A &amp; B');
  });
});

describe('decodeHtmlEntities (Spec 10034)', () => {
  it('still decodes text escaped twice, as Greenhouse content is', () => {
    expect(stripHtmlTags(decodeHtmlEntities('<p>ACOG&amp;rsquo;s mission</p>'))).toBe('ACOG’s mission');
  });

  it('decodes the full table and astral code points', () => {
    expect(decodeHtmlEntities('Caf&eacute; &trade; &#128512; &#x1F600;')).toBe('Café ™ 😀 😀');
  });

  it('decodes the names HTML defines, case-sensitively', () => {
    expect(decodeHtmlEntities('&AMP; &Amp;')).toBe('& &Amp;');
  });
});

describe('decodeHtmlEntities keeps &nbsp; a plain space (Spec 10034 review)', () => {
  it('decodes &nbsp; and &amp;nbsp; to a space, as before 0.9.0', () => {
    expect(decodeHtmlEntities('a&nbsp;b&NBSP;c')).toBe('a b c');
    expect(decodeHtmlEntities('a&amp;nbsp;b')).toBe('a b');
    // as in 0.8.0: the numeric form and a literal U+00A0 stay non-breaking
    expect(decodeHtmlEntities('a&#160;b\u00A0c')).toBe('a\u00A0b\u00A0c');
  });
});

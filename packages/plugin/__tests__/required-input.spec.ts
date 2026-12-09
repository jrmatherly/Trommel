import {
  CALLER_INPUT_DETAILS,
  hasRequiredInput,
  isCallerInputRow,
  missingInputDetail,
} from '../src/config/required-input';

/** Spec 10050 — sources that need a company input. */
describe('required input (Spec 10050)', () => {
  const jsonld = { requiresInput: ['companyUrl'] as const };
  const notion = { requiresInput: ['companySlug', 'companyUrl'] as const };

  it('passes a plugin that declares nothing', () => {
    expect(hasRequiredInput({}, {})).toBe(true);
    expect(hasRequiredInput(undefined, {})).toBe(true);
    expect(hasRequiredInput({ requiresInput: [] }, {})).toBe(true);
  });

  it('fails when none of the inputs is supplied', () => {
    expect(hasRequiredInput(jsonld, {})).toBe(false);
    expect(hasRequiredInput(jsonld, { companySlug: 'acme' })).toBe(false);
    expect(hasRequiredInput(notion, {})).toBe(false);
  });

  it('treats a blank value as missing', () => {
    expect(hasRequiredInput(jsonld, { companyUrl: '   ' })).toBe(false);
    expect(hasRequiredInput(notion, { companySlug: '', companyUrl: null })).toBe(false);
  });

  it('passes when any one of the inputs is supplied', () => {
    expect(hasRequiredInput(jsonld, { companyUrl: 'https://acme.example/careers' })).toBe(true);
    expect(hasRequiredInput(notion, { companySlug: 'abc' })).toBe(true);
    expect(hasRequiredInput(notion, { companyUrl: 'https://x.notion.site/abc' })).toBe(true);
  });

  it('names the inputs in the detail', () => {
    expect(missingInputDetail(['companyUrl'])).toBe('companyUrl required');
    expect(missingInputDetail(['companySlug', 'companyUrl'])).toBe('companySlug or companyUrl required');
    expect(CALLER_INPUT_DETAILS.has('companyUrl required')).toBe(true);
    expect(CALLER_INPUT_DETAILS.has('companySlug or companyUrl required')).toBe(true);
    // Every detail a plugin can build from its declaration, in any order (final review).
    for (const inputs of [['companySlug'], ['companyUrl'], ['companyUrl', 'companySlug'], ['companySlug', 'companyUrl']] as const) {
      expect(CALLER_INPUT_DETAILS.has(missingInputDetail(inputs))).toBe(true);
    }
  });

  it('reads a bad_input row with a missing-input detail as the caller’s', () => {
    expect(isCallerInputRow({ reason: 'bad_input', detail: 'companyUrl required' })).toBe(true);
    expect(isCallerInputRow({ reason: 'bad_input', detail: 'HTTP 404' })).toBe(false);
    expect(isCallerInputRow({ reason: 'bad_input' })).toBe(false);
    expect(isCallerInputRow({ reason: 'empty', detail: 'companyUrl required' })).toBe(false);
  });
});

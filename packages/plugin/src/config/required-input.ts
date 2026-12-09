import type { IPluginMetadata, PluginRequiredInput } from '../interfaces/plugin-metadata.interface';

/** The request fields a source may need (Spec 10050). */
type InputFields = Partial<Record<PluginRequiredInput, string | null | undefined>>;

function supplied(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Whether a search can run the source: it declares no required input, or the
 * request carries a non-blank value for at least one of them (Spec 10050).
 */
export function hasRequiredInput(
  meta: Pick<IPluginMetadata, 'requiresInput'> | undefined,
  input: InputFields,
): boolean {
  const required = meta?.requiresInput;
  if (!required || required.length === 0) return true;
  return required.some((field) => supplied(input[field]));
}

/** The `bad_input` detail a source reports when a named search sends none of its inputs. */
export function missingInputDetail(inputs: ReadonlyArray<PluginRequiredInput>): string {
  return `${inputs.join(' or ')} required`;
}

/**
 * Details of `bad_input` rows that report the caller's own input, not a fault
 * an operator can fix. Spec 10044's map logs these at warn, not error.
 */
export const CALLER_INPUT_DETAILS: ReadonlySet<string> = new Set(
  // Every declaration a plugin can make, in either order, so a new one needs no edit here.
  [['companyUrl'], ['companySlug'], ['companySlug', 'companyUrl'], ['companyUrl', 'companySlug']].map((inputs) =>
    missingInputDetail(inputs as PluginRequiredInput[]),
  ),
);

/** Whether a row is a `bad_input` that reports the caller's own input (Spec 10050). */
export function isCallerInputRow(row: { reason: string; detail?: string | null }): boolean {
  return row.reason === 'bad_input' && row.detail != null && CALLER_INPUT_DETAILS.has(row.detail);
}

/**
 * Spec 10047 (plan 11 W1) — "On Site" from a source's explicit on-site field.
 * Assay reads `On Site` before `isRemote` and before its own title and location
 * rules, so it is sent only when nothing else on the job says remote or hybrid.
 */
export const ON_SITE_WORK_FROM_HOME_TYPE = 'On Site';

/** `OnSite`, `onsite`, `ON_SITE`, `On Site`, `on-site`: the whole value, any case. */
export function isOnSiteValue(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^\s*on[\s_-]?site\s*$/i.test(value);
}

const REMOTE_OR_HYBRID_WORD = /\b(?:remote|hybrid)\b/i;

const LABELLED = '(?:work|location) (?:model|arrangement|location|type)\\s*:\\s*';
/**
 * The description phrases Assay reads as hybrid or remote (`assay/packages/triggers/src/work-mode.ts`,
 * HYBRID_TEXT and REMOTE_TEXT). Its negations and boilerplate are not mirrored: a match here only
 * withholds `On Site`, so erring towards a match is the safe side.
 */
const DESCRIPTION_MODE_PHRASE = new RegExp(
  `\\b(?:${[
    'hybrid[- ](?:work|working)(?: model| system| arrangement| schedule| policy| setup)?',
    'hybrid (?:role|position)',
    '[1-4] days? (?:a|per) week (?:in|at) (?:the|our) office',
    'this (?:is a|role is|position is) hybrid',
    `${LABELLED}hybrid`,
    '(?:fully|100%) remote (?:position|role|job|opportunity)',
    'this (?:is a|role is|position is) (?:fully |100% )?remote',
    'remote (?:position|role)',
    `${LABELLED}remote`,
  ].join('|')})\\b`,
  'i',
);

export interface OnSiteSignals {
  /** The work mode already derived from the structured field and the location text. */
  workFromHomeType: string | null | undefined;
  isRemote: boolean;
  title?: string | null;
  locationText?: string | null;
  /** Plain or HTML; only Assay's hybrid and remote phrases are looked for. */
  description?: string | null;
}

/**
 * `On Site` when `explicitOnSite` and no signal contradicts it: no derived work
 * mode, not `isRemote`, no "remote" or "hybrid" in the title or the location
 * text, and none of Assay's hybrid or remote phrases in the description.
 * Otherwise the current work mode, unchanged.
 */
export function onSiteWorkFromHomeType(explicitOnSite: boolean, job: OnSiteSignals): string | null {
  const current = job.workFromHomeType ?? null;
  if (!explicitOnSite || current || job.isRemote) return current;
  if (REMOTE_OR_HYBRID_WORD.test(job.title ?? '') || REMOTE_OR_HYBRID_WORD.test(job.locationText ?? '')) return current;
  if (DESCRIPTION_MODE_PHRASE.test(job.description ?? '')) return current;
  return ON_SITE_WORK_FROM_HOME_TYPE;
}

import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import type { JobPostDto } from '@ever-jobs/models';
import type { DiceApiJob } from './dice.types';

/** Off (`false`) keeps every copy and sends no fingerprint (Spec 10043). */
export const DICE_FOLD_COPIES_ENV = 'DICE_FOLD_COPIES';

const logger = new Logger('DiceFingerprint');
const warnedValues = new Set<string>();

/** Whether to fold copies and send `postingFingerprint`: on unless `false`; any other value warns once and is on. */
export function diceFoldCopies(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env[DICE_FOLD_COPIES_ENV]?.trim().toLowerCase();
  if (!raw || raw === 'true') return true;
  if (raw === 'false') return false;
  if (!warnedValues.has(raw)) {
    warnedValues.add(raw);
    logger.warn(`${DICE_FOLD_COPIES_ENV}=${raw} is not true or false; read as true`);
  }
  return true;
}

function normalise(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().toLowerCase() : '';
}

/** `v1:<sha256 hex>` of the search-API fields `JobPostDto.postingFingerprint` documents. */
export function dicePostingFingerprint(job: DiceApiJob): string {
  const parts = [
    job.clientBrandId?.trim() ? job.clientBrandId : `company:${job.companyName ?? ''}`,
    job.title,
    job.jobLocation?.displayName,
    job.employmentType,
    job.salary,
    job.summary,
  ];
  return `v1:${createHash('sha256').update(parts.map(normalise).join('\u001f')).digest('hex')}`;
}

/** A search job with its mapped post. */
export interface DiceSearchItem {
  raw: DiceApiJob;
  job: JobPostDto;
}

const postedAt = (raw: DiceApiJob): number => {
  const at = Date.parse(raw.postedDate ?? raw.modifiedDate ?? '');
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
};

/**
 * One item per fingerprint, in board order (Spec 10043). The kept copy is the earliest
 * posted (a missing date sorts last), then the smallest `id` as a string, so it is the
 * same whatever order the API returns. Its job gets `vacancyCount` = the copies when
 * there are several, and every job its `postingFingerprint`.
 */
export function foldDiceCopies(items: DiceSearchItem[]): DiceSearchItem[] {
  const groups = new Map<string, DiceSearchItem[]>();
  for (const item of items) {
    const key = dicePostingFingerprint(item.raw);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([fingerprint, group]) => {
    const kept = group.reduce((best, item) => {
      const byDate = postedAt(item.raw) - postedAt(best.raw);
      return byDate < 0 || (byDate === 0 && String(item.raw.id) < String(best.raw.id)) ? item : best;
    });
    kept.job.postingFingerprint = fingerprint;
    if (group.length > 1) kept.job.vacancyCount = group.length;
    return kept;
  });
}

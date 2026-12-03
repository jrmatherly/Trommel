import { createHash } from 'node:crypto';
import { JobPostDto } from '@ever-jobs/models';

/**
 * Representative id for a job the dedup engine rejected (Spec 10002 / SEC-1).
 * Stable across runs; it becomes the job's `dedupKey` only when two
 * representatives would otherwise share one.
 */
export function unclusteredId(job: JobPostDto): string {
  const digest = createHash('sha256')
    .update(`${job.site ?? ''}|${job.id ?? ''}|${job.jobUrl ?? ''}`)
    .digest('hex');
  return `unclustered:${digest.slice(0, 16)}`;
}

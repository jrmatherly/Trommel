/** Spec 10002 (SEC-8): the default cap on an outbound response body, in bytes. `0` means no cap. */
export const MAX_RESPONSE_BYTES_ENV_VAR = 'EVER_JOBS_HTTP_MAX_RESPONSE_BYTES';

/** 64 MiB, the largest limit any plugin sets for itself today (SimplifyJobs). */
export const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

/** Unset, blank, non-numeric or below one byte gives the default; `0` or negative gives `0` (no cap). */
export function resolveMaxResponseBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env[MAX_RESPONSE_BYTES_ENV_VAR]?.trim();
  if (!raw) return DEFAULT_MAX_RESPONSE_BYTES;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_MAX_RESPONSE_BYTES;
  if (value <= 0) return 0;
  return Math.floor(value) || DEFAULT_MAX_RESPONSE_BYTES;
}

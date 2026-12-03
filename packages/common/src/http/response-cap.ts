/** Spec 10002 (SEC-8): the default cap on an outbound response body, in bytes. `0` means no cap. */
export const MAX_RESPONSE_BYTES_ENV_VAR = 'EVER_JOBS_HTTP_MAX_RESPONSE_BYTES';

/** 64 MiB, the largest limit any plugin sets for itself today (SimplifyJobs). */
export const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

/** `0` means no cap; anything but plain decimal digits (`00`, `-0`, `1.5`, `1e6`) gives the default. */
export function resolveMaxResponseBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env[MAX_RESPONSE_BYTES_ENV_VAR]?.trim() ?? '';
  return /^(0|[1-9]\d*)$/.test(raw) ? Number(raw) : DEFAULT_MAX_RESPONSE_BYTES;
}

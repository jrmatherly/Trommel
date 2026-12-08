import type { IPluginMetadata } from '../interfaces/plugin-metadata.interface';

/** The `detail` of a named keyed source's `not_registered` row when it has no credential (Spec 10040). */
export const MISSING_CREDENTIALS_DETAIL = 'missing credentials';

function supplied(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Whether a search can run the source: it declares no credentials, or at least one
 * is supplied by the environment or by the request's `auth.<site>` (Spec 10040).
 */
export function hasAnyCredential(
  meta: Pick<IPluginMetadata, 'site' | 'credentials'> | undefined,
  auth: unknown,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const credentials = meta?.credentials;
  if (!credentials || credentials.length === 0) return true;
  const siteAuth = (auth as Record<string, Record<string, unknown> | undefined> | undefined)?.[meta.site];
  return credentials.some((c) => supplied(env[c.env]) || (c.auth !== undefined && supplied(siteAuth?.[c.auth])));
}

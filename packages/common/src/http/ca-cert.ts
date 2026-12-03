import { readFileSync } from 'fs';
import { rootCertificates } from 'tls';

const pemByPath = new Map<string, string>();

/** The PEM at `caCert`, read once per path per process. Throws when the file cannot be read or holds no certificate. */
export function readCaCert(caCert: string): string {
  let pem = pemByPath.get(caCert);
  if (pem === undefined) {
    try {
      pem = readFileSync(caCert, 'utf8');
    } catch {
      throw new Error(`caCert: cannot read ${caCert}`);
    }
    if (!pem.includes('-----BEGIN CERTIFICATE-----')) throw new Error(`caCert: ${caCert} is not a PEM certificate`);
    pemByPath.set(caCert, pem);
  }
  return pem;
}

/** Node's bundled roots plus `pem`: the extra CA is trusted in addition, never instead. */
export function caBundle(pem: string): string[] {
  return [...rootCertificates, pem];
}

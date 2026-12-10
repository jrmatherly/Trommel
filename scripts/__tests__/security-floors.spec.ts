/**
 * Spec 10058: these packages run in production (zod through the MCP SDK, @graphql-tools/utils in the
 * API's GraphQL), so no lockfile copy may fall below the release that fixed their advisories.
 */

import * as fs from 'fs';
import * as path from 'path';

const FLOORS: Record<string, string> = {
  zod: '4.6.6', // GHSA-mrhx-c7xc-m3w5
  '@graphql-tools/utils': '12.0.2', // GHSA-7mx3-vvmw-hjmv, GHSA-c4qx-w738-7hr3
};

const lock = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', '..', 'package-lock.json'), 'utf8'),
) as { packages: Record<string, { version?: string }> };

const copiesOf = (name: string): [string, string][] =>
  Object.entries(lock.packages)
    .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
    .map(([key, entry]) => [key, entry.version ?? '']);

const parts = (version: string): number[] => version.split('-')[0].split('.').map(Number);

const atLeast = (version: string, floor: string): boolean => {
  const [a, b] = [parts(version), parts(floor)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
};

describe('security floors in package-lock.json', () => {
  it('atLeast compares numerically and ignores a prerelease suffix', () => {
    expect(atLeast('4.10.0', '4.6.6')).toBe(true);
    expect(atLeast('4.6.6-beta.1', '4.6.6')).toBe(true);
    expect(atLeast('3.25.76', '4.6.6')).toBe(false);
    expect(atLeast('12.0.1', '12.0.2')).toBe(false);
  });

  it.each(Object.entries(FLOORS))('every %s copy is at least %s', (name, floor) => {
    const copies = copiesOf(name);
    expect(copies.length).toBeGreaterThan(0);
    expect(copies.filter(([, version]) => !atLeast(version, floor))).toEqual([]);
  });
});

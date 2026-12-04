/**
 * The Prisma CLI generates the client the runtime loads, so the lockfile must
 * hold `prisma` (and the engines it downloads) at the version of
 * `@prisma/client`. `npm audit fix` once lowered the CLI alone (Spec 10003),
 * and the image build only warns when `prisma generate` goes wrong.
 */

import * as fs from 'fs';
import * as path from 'path';

const lock = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', '..', 'package-lock.json'), 'utf8'),
) as { packages: Record<string, { version?: string }> };

const versionOf = (name: string): string | undefined => lock.packages[`node_modules/${name}`]?.version;

describe('Prisma versions in package-lock.json', () => {
  const client = versionOf('@prisma/client');

  it('has @prisma/client', () => {
    expect(client).toMatch(/^\d+\.\d+\.\d+/);
  });

  it.each(['prisma', '@prisma/engines', '@prisma/config'])('%s matches @prisma/client', (name) => {
    expect(versionOf(name)).toBe(client);
  });
});

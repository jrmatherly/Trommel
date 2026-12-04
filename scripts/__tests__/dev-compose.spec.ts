/**
 * Fork (Spec 10003): `docker-compose.dev.yml` publishes on loopback only and
 * needs a real key. Without `!override` Compose appends the dev port to the base
 * file's all-interfaces entry, and a `:-` default on `API_KEYS` hands the dev
 * container a key that is in the repo whenever `.env` leaves it empty.
 */

import * as fs from 'fs';
import * as path from 'path';

const DEV_FILE = path.join(__dirname, '..', '..', 'docker-compose.dev.yml');

export function devComposeProblems(text: string): string[] {
  const problems: string[] = [];
  const lines = text.split('\n');

  const start = lines.findIndex((l) => /^\s*ports:\s*!override\s*$/.test(l));
  if (start === -1) {
    problems.push('no `ports: !override`');
  } else {
    const entries: string[] = [];
    for (const line of lines.slice(start + 1)) {
      const entry = /^\s*-\s*(.*)$/.exec(line);
      if (!entry) break;
      entries.push(entry[1]);
    }
    if (entries.length === 0) problems.push('`ports: !override` has no entries');
    for (const e of entries) if (!e.startsWith('"127.0.0.1:')) problems.push(`port ${e} is not on 127.0.0.1`);
  }

  const apiKeys = lines.filter((l) => /^\s*API_KEYS:/.test(l));
  if (apiKeys.length !== 1) problems.push(`expected one API_KEYS line, found ${apiKeys.length}`);
  for (const l of apiKeys) if (l.includes(':-')) problems.push(`API_KEYS has a default: ${l.trim()}`);

  return problems;
}

describe('fork: docker-compose.dev.yml', () => {
  const text = fs.readFileSync(DEV_FILE, 'utf8');

  it('binds loopback with ports: !override and gives API_KEYS no default', () => {
    expect(devComposeProblems(text)).toEqual([]);
  });

  it.each([
    ['the tag is dropped', (t: string) => t.replace('ports: !override', 'ports:')],
    ['an entry is on every interface', (t: string) => t.replace('"127.0.0.1:${PORT:-3001}:3001"', '"${PORT:-3001}:3001"')],
    ['a second entry is added', (t: string) => t.replace(/(ports: !override\n)/, '$1      - "3002:3002"\n')],
    ['API_KEYS gets a default back', (t: string) => t.replace(/API_KEYS: .*/, 'API_KEYS: ${API_KEYS:-dev-api-key-12345}')],
  ])('fails when %s (red control)', (_, mutate) => {
    const mutated = mutate(text);
    expect(mutated).not.toBe(text);
    expect(devComposeProblems(mutated)).not.toEqual([]);
  });
});

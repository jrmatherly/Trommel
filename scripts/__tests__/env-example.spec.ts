/**
 * `.env.example` is read three ways: dotenv strips an inline `# comment`,
 * `docker run --env-file` keeps it as part of the value, and Compose turns
 * `KEY=   # text` into the value `# text`. That once made the published comment
 * a live API key (Spec 10003), so every value here must read the same in all
 * three: no whitespace, `#`, quotes or `$`, and comments on their own line.
 */

import * as fs from 'fs';
import * as path from 'path';

interface Assignment {
  line: number;
  key: string;
  value: string;
  commented: boolean;
}

const ASSIGNMENT = /^(#\s*)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const PLAIN_VALUE = /^[^\s#"'$]*$/;
const FORK_BLOCK = /^# ── Fork settings/;

const parse = (text: string): { active: Assignment[]; forkCommented: Assignment[] } => {
  const active: Assignment[] = [];
  const forkCommented: Assignment[] = [];
  let inForkBlock = false;
  text.split('\n').forEach((raw, i) => {
    if (FORK_BLOCK.test(raw)) inForkBlock = true;
    const m = ASSIGNMENT.exec(raw);
    if (!m) return;
    const a = { line: i + 1, key: m[2], value: m[3], commented: Boolean(m[1]) };
    if (!a.commented) active.push(a);
    else if (inForkBlock) forkCommented.push(a);
  });
  return { active, forkCommented };
};

const badLines = (text: string): string[] => {
  const { active, forkCommented } = parse(text);
  return [...active, ...forkCommented]
    .filter((a) => !PLAIN_VALUE.test(a.value))
    .map((a) => `${a.line}: ${a.key}=${a.value}`);
};

const lastValue = (text: string, key: string): string | undefined =>
  parse(text).active.filter((a) => a.key === key).pop()?.value;

describe('.env.example', () => {
  const text = fs.readFileSync(path.resolve(__dirname, '..', '..', '.env.example'), 'utf8');

  it('has active lines to check', () => {
    expect(parse(text).active.length).toBeGreaterThan(0);
  });

  it('keeps every active value and every commented fork-block value bare', () => {
    expect(badLines(text)).toEqual([]);
  });

  it('turns auth and the rate limit on with the last assignment', () => {
    expect(lastValue(text, 'ENABLE_API_KEY_AUTH')).toBe('true');
    expect(lastValue(text, 'RATE_LIMIT_ENABLED')).toBe('true');
  });

  it('ships no API key', () => {
    expect(lastValue(text, 'API_KEYS')).toBe('');
  });

  it.each(['API_KEYS=   # c', 'X="q"', 'X=a#b', 'X=a\tb', 'X=$HOME'])('flags %j', (line) => {
    expect(badLines(line)).toHaveLength(1);
  });

  it('flags an inline comment on a commented fork-block line only', () => {
    expect(badLines('# MCP_HTTP_TOKEN=   # secret')).toEqual([]);
    expect(badLines('# ── Fork settings\n# MCP_HTTP_TOKEN=   # secret')).toHaveLength(1);
  });
});

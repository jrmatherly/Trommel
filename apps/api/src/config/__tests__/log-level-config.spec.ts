import { isLogLevelName, resolveLogLevels } from '../log-level-config';

/** Spec 10030 §2.1 — `LOG_LEVEL` picks which of Nest's levels the API prints. */
describe('resolveLogLevels', () => {
  it.each([undefined, '', '   '])('keeps every level for %p (no logger option)', (value) => {
    expect(resolveLogLevels({ LOG_LEVEL: value })).toBeUndefined();
  });

  it.each([
    ['error', ['fatal', 'error']],
    ['warn', ['fatal', 'error', 'warn']],
    ['info', ['fatal', 'error', 'warn', 'log']],
    ['debug', ['fatal', 'error', 'warn', 'log', 'debug']],
    ['verbose', ['fatal', 'error', 'warn', 'log', 'debug', 'verbose']],
  ])('maps %s cumulatively', (value, levels) => {
    expect(resolveLogLevels({ LOG_LEVEL: value })).toEqual(levels);
  });

  it('ignores case and surrounding whitespace', () => {
    expect(resolveLogLevels({ LOG_LEVEL: ' DEBUG ' })).toEqual(['fatal', 'error', 'warn', 'log', 'debug']);
  });

  it('keeps every level for an unknown value, so the boot error assertEnv raises is printed', () => {
    expect(resolveLogLevels({ LOG_LEVEL: 'loud' })).toBeUndefined();
  });
});

describe('isLogLevelName', () => {
  it.each(['error', 'WARN', ' Info ', 'debug', 'verbose'])('accepts %p', (value) => {
    expect(isLogLevelName(value)).toBe(true);
  });

  it.each(['loud', 'log', 'fatal', ''])('refuses %p', (value) => {
    expect(isLogLevelName(value)).toBe(false);
  });
});

/**
 * Pure env resolver for `LOG_LEVEL` (Spec 10030).
 *
 * `main.ts` reads it before `NestFactory.create`, because Nest's logger is
 * chosen there, before the configuration factory (and so `assertEnv`) runs.
 */

import type { LogLevel } from '@nestjs/common';

type Env = Readonly<Record<string, string | undefined>>;

export const LOG_LEVEL_ENV_VAR = 'LOG_LEVEL';

/** The accepted values, most to least severe. Each includes the ones before it. */
export const LOG_LEVEL_NAMES = ['error', 'warn', 'info', 'debug', 'verbose'] as const;

type LogLevelName = (typeof LOG_LEVEL_NAMES)[number];

const NEST_LEVELS: Record<LogLevelName, LogLevel[]> = {
  error: ['fatal', 'error'],
  warn: ['fatal', 'error', 'warn'],
  info: ['fatal', 'error', 'warn', 'log'],
  debug: ['fatal', 'error', 'warn', 'log', 'debug'],
  verbose: ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'],
};

const normalize = (value: string): string => value.trim().toLowerCase();

/** True for one of `LOG_LEVEL_NAMES`, in any case, surrounding whitespace ignored. */
export function isLogLevelName(value: string): boolean {
  return (LOG_LEVEL_NAMES as readonly string[]).includes(normalize(value));
}

/**
 * Resolve `LOG_LEVEL` to the Nest levels to print.
 *
 * - Unset or blank: `undefined`, so Nest prints every level (the behaviour
 *   before Spec 10030).
 * - One of `LOG_LEVEL_NAMES`: that level and every more severe one.
 * - Anything else: `undefined`. Never throws: `assertEnv` stops the boot over
 *   it, and every level stays on so that error is printed.
 */
export function resolveLogLevels(env: Env): LogLevel[] | undefined {
  const raw = env[LOG_LEVEL_ENV_VAR];
  if (raw === undefined || !isLogLevelName(raw)) return undefined;
  return [...NEST_LEVELS[normalize(raw) as LogLevelName]];
}

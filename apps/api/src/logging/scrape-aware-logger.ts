import { ConsoleLogger, type ConsoleLoggerOptions } from '@nestjs/common';
import { getScrapeContext } from '@ever-jobs/common';
import { MAX_LOG_REPEAT_MINUTES } from '../jobs/source-log-level';

/** Fallback of `EVER_JOBS_LOG_REPEAT_MINUTES`, as `configuration.ts` has it. */
const DEFAULT_LOG_REPEAT_MINUTES = 60;
/** Most (site, context, message) keys the warn window remembers (Spec 10051). */
const DEFAULT_MAX_WARN_KEYS = 2_000;

/**
 * Spec 10051 — the logger is built before `ConfigService` exists, so it reads
 * `EVER_JOBS_LOG_REPEAT_MINUTES` itself: an integer from 0 to
 * `MAX_LOG_REPEAT_MINUTES`, else 60 (`env-check.ts` stops the boot on such a value).
 */
export function readLogRepeatMinutes(env: NodeJS.ProcessEnv): number {
  const raw = env.EVER_JOBS_LOG_REPEAT_MINUTES?.trim();
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_LOG_REPEAT_MINUTES;
  const minutes = Number(raw);
  return minutes <= MAX_LOG_REPEAT_MINUTES ? minutes : DEFAULT_LOG_REPEAT_MINUTES;
}

export interface WarnRepeatOptions {
  /** Window in minutes; 0 prints every copy. Default: `EVER_JOBS_LOG_REPEAT_MINUTES`. */
  repeatMinutes?: number;
  now?: () => number;
  maxKeys?: number;
}

/**
 * Spec 10045 (plan 11 G3) — the API's logger. An `error` logged while a scrape
 * is in scope (a plugin catching its own failure) prints at debug: the fan-out
 * already logs that source's outcome once, at the level its reason needs
 * (Spec 10044). Outside a scrape every level prints as `ConsoleLogger` does.
 *
 * Spec 10051 (plan 12 W1) — a `warn` inside a scrape prints at warn once per
 * (site, logger context, message) and window; a repeat within the window prints
 * at debug. A plugin's warn is often the only trace of a failure it reports as
 * `empty`, so it is never demoted outright.
 */
export class ScrapeAwareLogger extends ConsoleLogger {
  private readonly repeatMs: number;
  private readonly now: () => number;
  private readonly maxKeys: number;
  /** Key → when it last printed at warn; insertion order is recency. */
  private readonly warnedAt = new Map<string, number>();

  constructor(options: ConsoleLoggerOptions = {}, repeat: WarnRepeatOptions = {}) {
    super(options);
    this.repeatMs = (repeat.repeatMinutes ?? readLogRepeatMinutes(process.env)) * 60_000;
    this.now = repeat.now ?? Date.now;
    this.maxKeys = Math.max(1, repeat.maxKeys ?? DEFAULT_MAX_WARN_KEYS);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    if (!getScrapeContext()?.site) {
      super.error(message, ...optionalParams);
      return;
    }
    if (!this.isLevelEnabled('debug')) return;
    // `Logger.error(msg)` arrives as (msg, undefined, context); this parse drops the undefined.
    const { messages, context, stack } = this.getContextAndStackAndMessagesToPrint([message, ...optionalParams]);
    // JSON mode carries the stack in the object. Text mode prints it after the line, on the
    // line's stream (stdout): `printStackTrace` would send it to stderr, read as an error.
    this.printMessages(messages, context, 'debug', undefined, stack as string | undefined);
    if (stack && !this.options.json) process.stdout.write(`${stack}\n`);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    const site = getScrapeContext()?.site;
    if (!site || this.repeatMs <= 0) {
      super.warn(message, ...optionalParams);
      return;
    }
    const { messages, context } = this.getContextAndMessagesToPrint([message, ...optionalParams]);
    const key = `${site}\u0000${context ?? ''}\u0000${messages.map(keyText).join('\u0000')}`;
    const now = this.now();
    const last = this.warnedAt.get(key);
    if (last !== undefined && now - last < this.repeatMs) {
      // A hit moves the key to the end, so a line seen every search is the last to go.
      this.warnedAt.delete(key);
      this.warnedAt.set(key, last);
      if (this.isLevelEnabled('debug')) this.printMessages(messages, context, 'debug');
      return;
    }
    this.remember(key, now);
    super.warn(message, ...optionalParams);
  }

  private remember(key: string, now: number): void {
    this.warnedAt.delete(key);
    if (this.warnedAt.size >= this.maxKeys) {
      for (const [k, at] of this.warnedAt) {
        if (now - at >= this.repeatMs) this.warnedAt.delete(k);
      }
    }
    if (this.warnedAt.size >= this.maxKeys) {
      const oldest = this.warnedAt.keys().next().value;
      if (oldest !== undefined) this.warnedAt.delete(oldest);
    }
    this.warnedAt.set(key, now);
  }
}

function keyText(message: unknown): string {
  if (typeof message === 'string') return message;
  try {
    return JSON.stringify(message) ?? String(message);
  } catch {
    return String(message);
  }
}

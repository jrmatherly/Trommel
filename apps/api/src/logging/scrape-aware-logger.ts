import { ConsoleLogger } from '@nestjs/common';
import { getScrapeContext } from '@ever-jobs/common';

/**
 * Spec 10045 (plan 11 G3) — the API's logger. An `error` logged while a scrape
 * is in scope (a plugin catching its own failure) prints at debug: the fan-out
 * already logs that source's outcome once, at the level its reason needs
 * (Spec 10044). Outside a scrape every level prints as `ConsoleLogger` does.
 */
export class ScrapeAwareLogger extends ConsoleLogger {
  error(message: unknown, ...optionalParams: unknown[]): void {
    if (!getScrapeContext()?.site) {
      super.error(message, ...optionalParams);
      return;
    }
    if (!this.isLevelEnabled('debug')) return;
    // `Logger.error(msg)` arrives as (msg, undefined, context); this parse drops the undefined.
    const { messages, context, stack } = this.getContextAndStackAndMessagesToPrint([message, ...optionalParams]);
    // JSON mode carries the stack in the object; text mode prints it after, as `error` does.
    this.printMessages(messages, context, 'debug', undefined, stack as string | undefined);
    this.printStackTrace(stack as string);
  }
}

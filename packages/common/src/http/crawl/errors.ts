/**
 * Errors raised by the crawl-policy layer (Spec 1690). Each carries a stable
 * `code` so `classifyScrapeError` can turn it into a per-source diagnostic
 * instead of an opaque failure.
 */

export abstract class CrawlPolicyError extends Error {
  abstract readonly code: string;

  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** A request waited longer than `maxQueueWaitMs` for its rate-limit slot. */
export class CrawlQueueTimeoutError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_QUEUE_TIMEOUT';

  constructor(readonly bucket: string, readonly waitedMs: number) {
    super(`Rate-limit slot for ${bucket} not granted within ${waitedMs}ms`);
  }
}

/**
 * The server asked us to back off for longer than we are willing to wait
 * (`Retry-After` over `maxRetryAfterMs` with `retryAfterOverMax: 'give-up'`), or the
 * bucket is still cooling down from that request.
 */
export class HostCoolingDownError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_HOST_COOLING_DOWN';

  constructor(readonly bucket: string, readonly retryAfterMs: number, readonly status?: number) {
    super(
      `${bucket} asked us to back off for ${Math.round(retryAfterMs / 1000)}s` +
        (status ? ` (HTTP ${status})` : '') +
        '; not retrying early',
    );
  }
}

const unreachablePolicyMessage = (refusal: string, url: string) =>
  `robots.txt ${refusal}; refused ${url} by EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=disallow`;

/**
 * robots.txt disallows the URL for our User-Agent (`robotsTxt: 'respect'`), or,
 * with `refusal`, the unreachable policy refused a file too costly to evaluate
 * (Spec 10007 §4.4). An unreachable file is {@link RobotsUnreachableError}.
 */
export class RobotsDisallowedError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_ROBOTS_DISALLOWED';

  constructor(
    readonly url: string,
    readonly refusal?: string,
  ) {
    super(refusal ? unreachablePolicyMessage(refusal, url) : `robots.txt disallows ${url}`);
  }
}

/**
 * robots.txt could not be fetched (5xx, 429, network) and the unreachable policy
 * refuses until it can (Spec 10009): a site availability problem, not a rule.
 */
export class RobotsUnreachableError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_ROBOTS_UNREACHABLE';

  constructor(
    readonly url: string,
    readonly refusal: string,
  ) {
    super(unreachablePolicyMessage(refusal, url));
  }
}

/** The error for a robots.txt refusal: `RobotsTxtCache` sets `refusal` to `unreachable (<why>)` for an unreachable file. */
export function robotsRefusalError(url: string, refusal: string | undefined): RobotsDisallowedError | RobotsUnreachableError {
  return refusal?.startsWith('unreachable') ? new RobotsUnreachableError(url, refusal) : new RobotsDisallowedError(url, refusal);
}

/** The destination resolves to a loopback / private / link-local address. */
export class EgressBlockedError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_EGRESS_BLOCKED';

  constructor(readonly target: string, readonly reason: string) {
    super(`Refusing to connect to ${target}: ${reason}`);
  }
}

export function isCrawlPolicyError(err: unknown): err is CrawlPolicyError {
  return err instanceof CrawlPolicyError;
}

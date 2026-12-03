import { HttpException, Logger } from '@nestjs/common';
import { unwrapResolverError } from '@apollo/server/errors';
import { GraphQLError, GraphQLFormattedError, ValidationRule } from 'graphql';
import { getRequestId } from '@ever-jobs/common';
import { publicMessage } from '../filters/public-error';

type Env = Readonly<Record<string, string | undefined>>;

export const MAX_SEARCHES_PER_OPERATION_ENV_VAR = 'EVER_JOBS_GRAPHQL_MAX_SEARCHES_PER_OPERATION';
export const DEFAULT_MAX_SEARCHES_PER_OPERATION = 5;

/**
 * Refuses a document with more than `max` `searchJobs` field nodes. Counting nodes
 * (every operation, fragment, alias and `@include`/`@skip` branch) is an upper bound
 * on the searches that can run, and the refusal comes before any resolver runs.
 */
export function maxSearchFieldsRule(max: number): ValidationRule {
  return (context) => {
    let count = 0;
    return {
      Field(node) {
        if (node.name.value === 'searchJobs') count++;
      },
      Document: {
        leave() {
          if (count > max) {
            context.reportError(
              new GraphQLError(`Too many searchJobs fields in one operation: ${count} (max ${max})`),
            );
          }
        },
      },
    };
  };
}

const logger = new Logger('GraphQL');

/** `0` means no cap; anything but plain decimal digits (`00`, `1e1`, `-1`) falls back to the default. */
function maxSearchesPerOperation(env: Env): number {
  const raw = env[MAX_SEARCHES_PER_OPERATION_ENV_VAR]?.trim() ?? '';
  return /^(0|[1-9]\d*)$/.test(raw) ? Number(raw) : DEFAULT_MAX_SEARCHES_PER_OPERATION;
}

/**
 * Keeps a deliberate error (an `HttpException`, or a parse, validation or variable error
 * raised before any resolver ran) as Nest and Apollo shaped it. Anything else a resolver
 * threw, a `GraphQLError` included, is logged and replaced with a reference to the log.
 */
function formatError(formatted: GraphQLFormattedError, error?: unknown): GraphQLFormattedError {
  const original = unwrapResolverError(error);
  // The stack trace repeats the raw message and names source files.
  const { stacktrace: _stack, ...extensions } = formatted.extensions ?? {};
  const beforeExecution = original === error && error instanceof GraphQLError;
  if (original instanceof HttpException || beforeExecution) {
    return { ...formatted, extensions };
  }
  const requestId = getRequestId();
  const { message, stack } = original instanceof Error ? original : { message: String(original), stack: undefined };
  logger.error(`Unhandled exception [${requestId ?? '-'}] at ${formatted.path?.join('.') ?? '-'}: ${message}`, stack);
  return {
    message: publicMessage(original, requestId),
    locations: formatted.locations,
    path: formatted.path,
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  };
}

export function graphqlSecurityOptions(env: Env = process.env) {
  const max = maxSearchesPerOperation(env);
  return {
    validationRules: max > 0 ? [maxSearchFieldsRule(max)] : [],
    introspection: true,
    formatError,
  };
}

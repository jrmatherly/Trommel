import { HttpException } from '@nestjs/common';
import { unwrapResolverError } from '@apollo/server/errors';
import { GraphQLError, GraphQLFormattedError, ValidationRule } from 'graphql';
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

/** `0` means no cap; anything that is not a non-negative integer falls back to the default. */
function maxSearchesPerOperation(env: Env): number {
  const raw = env[MAX_SEARCHES_PER_OPERATION_ENV_VAR]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_MAX_SEARCHES_PER_OPERATION;
}

/**
 * Keeps a deliberate error (an `HttpException`, a parse or validation error) as Nest
 * and Apollo shaped it, and replaces any other resolver error with a reference to the log.
 */
function formatError(formatted: GraphQLFormattedError, error?: unknown): GraphQLFormattedError {
  const original = unwrapResolverError(error);
  // The stack trace repeats the raw message and names source files.
  const { stacktrace: _stack, ...extensions } = formatted.extensions ?? {};
  if (original instanceof HttpException || original instanceof GraphQLError) {
    return { ...formatted, extensions };
  }
  return {
    message: publicMessage(original),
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

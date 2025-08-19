export interface RetryOptions {
  /** Number of additional attempts after the first one. */
  retries: number;
  delayMs: number;
  /** Maximum delay used by exponential backoff. */
  maxDelayMs?: number;
  shouldRetry?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void;
}

export interface RetryOutcome<T> {
  value: T;
  attempts: number;
}

export class NonRetryableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "NonRetryableError";
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Retries transient failures with capped exponential backoff.
 * Attempts are 1-based; `retries` counts additional attempts.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<RetryOutcome<T>> {
  if (!Number.isInteger(options.retries) || options.retries < 0) {
    throw new TypeError(`retries must be a non-negative integer, received ${options.retries}`);
  }
  if (!Number.isFinite(options.delayMs) || options.delayMs < 0) {
    throw new TypeError(`delayMs must be a non-negative number, received ${options.delayMs}`);
  }
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxDelayMs = options.maxDelayMs ?? 20_000;
  const totalAttempts = options.retries + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      const value = await fn(attempt);
      return { value, attempts: attempt };
    } catch (error) {
      lastError = error;
      const retryable = !(error instanceof NonRetryableError) && (options.shouldRetry?.(error) ?? true);
      if (!retryable || attempt === totalAttempts) break;
      const delayMs = Math.min(options.delayMs * 2 ** (attempt - 1), maxDelayMs);
      options.onRetry?.({ attempt, error, delayMs });
      await sleep(delayMs);
    }
  }

  throw lastError;
}

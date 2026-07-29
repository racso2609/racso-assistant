export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  isRetryable: (err: unknown) => boolean;
  onRetry?: (attempt: number, err: unknown, delayMs: number) => void;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryWithBackoff<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const { maxAttempts, baseDelayMs, maxDelayMs, isRetryable, onRetry } = options;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts || !isRetryable(err)) throw err;
      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
      const jitter = Math.floor(Math.random() * 250);
      const total = delay + jitter;
      onRetry?.(attempt, err, total);
      await sleep(total);
    }
  }

  throw lastError;
}

export function getErrorStatus(err: unknown): string | number | undefined {
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    if (typeof e['status'] === 'string' || typeof e['status'] === 'number') return e['status'];
    if (typeof e['code'] === 'string' || typeof e['code'] === 'number') return e['code'];
  }
  return undefined;
}

export function errorIncludes(err: unknown, needles: string[]): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return needles.some((n) => msg.includes(n));
}

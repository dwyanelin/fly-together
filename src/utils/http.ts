const RETRYABLE_ERROR_CODES = new Set([
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EAI_AGAIN',
  'ENOTFOUND'
]);

const MAX_DETAIL_LENGTH = 200;

export interface RetryableCheckOptions {
  retryOn429?: boolean;
}

export interface RetryOptions {
  label: string;
  maxAttempts?: number;
  initialDelayMs?: number;
  jitterRatio?: number;
  isRetryable?: (error: unknown) => boolean;
}

interface HttpErrorLike {
  isAxiosError?: boolean;
  code?: string;
  message?: string;
  response?: {
    status?: number;
    data?: unknown;
  };
}

function asHttpError(error: unknown): HttpErrorLike | null {
  if (typeof error === 'object' && error !== null) {
    return error as HttpErrorLike;
  }
  return null;
}

export function isRetryableHttpError(
  error: unknown,
  options: RetryableCheckOptions = {}
): boolean {
  const err = asHttpError(error);
  if (!err) return false;

  if (err.code && RETRYABLE_ERROR_CODES.has(err.code)) {
    return true;
  }

  const status = err.response?.status;
  if (typeof status === 'number') {
    if (status === 408 || status >= 500) return true;
    if (options.retryOn429 && status === 429) return true;
  }

  return false;
}

function extractResponseDetail(data: unknown): string {
  if (data === undefined || data === null) return '';

  let raw: string;
  if (typeof data === 'string') {
    raw = data.trim();
  } else if (typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) {
      raw = record.message.trim();
    } else if (typeof record.error === 'string' && record.error.trim()) {
      raw = record.error.trim();
    } else {
      try {
        raw = JSON.stringify(data);
      } catch {
        return '';
      }
    }
  } else {
    raw = String(data);
  }

  if (raw.length <= MAX_DETAIL_LENGTH) return raw;
  return `${raw.slice(0, MAX_DETAIL_LENGTH)}...`;
}

/**
 * Formats an error into a concise, safe single-line summary without dumping
 * raw Axios config/request internals (headers, query keys, redirect URLs).
 */
export function formatErrorSummary(error: unknown): string {
  const err = asHttpError(error);
  if (!err) return String(error);

  const status = err.response?.status;
  const code = err.code;
  const detail = extractResponseDetail(err.response?.data);
  const message = typeof err.message === 'string' && err.message ? err.message : 'Unknown error';

  if (typeof status === 'number') {
    return detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}: ${message}`;
  }

  if (code) {
    return `${message} (code=${code})`;
  }

  return message;
}

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const {
    label,
    maxAttempts = 3,
    initialDelayMs = 1000,
    jitterRatio = 0.25,
    isRetryable = (error: unknown) => isRetryableHttpError(error)
  } = options;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryable(error)) {
        throw error;
      }

      const baseDelay = initialDelayMs * Math.pow(2, attempt - 1);
      const jitter = jitterRatio > 0 ? Math.round(Math.random() * baseDelay * jitterRatio) : 0;
      const delay = baseDelay + jitter;

      console.warn(
        `${label} request failed (attempt ${attempt}/${maxAttempts}): ${formatErrorSummary(error)}. Retrying in ${delay}ms...`
      );
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

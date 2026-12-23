import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatErrorSummary, isRetryableHttpError, withRetry } from '../../src/utils/http.js';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('isRetryableHttpError', () => {
  it('returns true for transient network error codes', () => {
    for (const code of ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'ENOTFOUND']) {
      expect(isRetryableHttpError({ code })).toBe(true);
    }
  });

  it('returns true for HTTP 408 and 5xx responses', () => {
    expect(isRetryableHttpError({ response: { status: 408 } })).toBe(true);
    expect(isRetryableHttpError({ response: { status: 500 } })).toBe(true);
    expect(isRetryableHttpError({ response: { status: 503 } })).toBe(true);
  });

  it('respects retryOn429 option for HTTP 429', () => {
    expect(isRetryableHttpError({ response: { status: 429 } })).toBe(false);
    expect(isRetryableHttpError({ response: { status: 429 } }, { retryOn429: true })).toBe(true);
  });

  it('returns false for non-retryable 4xx errors and primitives', () => {
    expect(isRetryableHttpError({ response: { status: 400 } })).toBe(false);
    expect(isRetryableHttpError({ response: { status: 401 } })).toBe(false);
    expect(isRetryableHttpError({ response: { status: 404 } })).toBe(false);
    expect(isRetryableHttpError(new Error('Generic error'))).toBe(false);
    expect(isRetryableHttpError(null)).toBe(false);
    expect(isRetryableHttpError('boom')).toBe(false);
  });
});

describe('formatErrorSummary', () => {
  it('formats HTTP error with message/error fields or JSON payload safely', () => {
    expect(
      formatErrorSummary({
        response: { status: 401, data: { message: 'Invalid token' } },
        message: 'Request failed'
      })
    ).toBe('HTTP 401: Invalid token');

    expect(
      formatErrorSummary({
        response: { status: 429, data: { error: 'Your account has run out of searches.' } },
        message: 'Request failed'
      })
    ).toBe('HTTP 429: Your account has run out of searches.');

    expect(
      formatErrorSummary({
        response: { status: 500, data: { detail: 'upstream crash' } },
        message: 'Request failed'
      })
    ).toBe('HTTP 500: {"detail":"upstream crash"}');
  });

  it('formats HTTP error with string, primitive, empty, or unserializable response data', () => {
    expect(
      formatErrorSummary({
        response: { status: 502, data: '  Bad Gateway  ' },
        message: 'Request failed'
      })
    ).toBe('HTTP 502: Bad Gateway');

    expect(
      formatErrorSummary({
        response: { status: 503, data: 12345 },
        message: 'Service Unavailable'
      })
    ).toBe('HTTP 503: 12345');

    expect(
      formatErrorSummary({
        response: { status: 504 },
        message: 'Gateway Timeout'
      })
    ).toBe('HTTP 504: Gateway Timeout');

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(
      formatErrorSummary({
        response: { status: 500, data: circular },
        message: 'Server Error'
      })
    ).toBe('HTTP 500: Server Error');
  });

  it('truncates overly long response detail payloads', () => {
    const longBody = 'x'.repeat(250);
    const formatted = formatErrorSummary({
      response: { status: 500, data: longBody },
      message: 'Server Error'
    });
    expect(formatted).toBe(`HTTP 500: ${'x'.repeat(200)}...`);
  });

  it('formats timeout/code errors without leaking config or request internals', () => {
    const formatted = formatErrorSummary({
      isAxiosError: true,
      code: 'ECONNABORTED',
      message: 'timeout of 25000ms exceeded',
      config: { url: 'https://secret.example.com?api_key=SECRET' },
      request: {
        _currentUrl: 'https://script.googleusercontent.com/macros/echo?user_content_key=SECRET'
      }
    });
    expect(formatted).toBe('timeout of 25000ms exceeded (code=ECONNABORTED)');
    expect(formatted).not.toContain('SECRET');
  });

  it('formats plain Errors, empty objects, and non-object values', () => {
    expect(formatErrorSummary(new Error('plain failure'))).toBe('plain failure');
    expect(formatErrorSummary({})).toBe('Unknown error');
    expect(formatErrorSummary('raw string error')).toBe('raw string error');
  });
});

describe('withRetry', () => {
  it('returns immediately on first success', async () => {
    const fn = vi.fn().mockResolvedValue('ok');

    const result = await withRetry(fn, { label: 'Test API' });

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(1);
  });

  it('retries retryable errors with exponential backoff and succeeds', async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout' })
      .mockRejectedValueOnce({ response: { status: 503 }, message: 'Service Unavailable' })
      .mockResolvedValueOnce('recovered');

    const promise = withRetry(fn, {
      label: 'Test API',
      maxAttempts: 3,
      initialDelayMs: 500,
      jitterRatio: 0
    });

    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toBe('recovered');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it('applies random jitter when jitterRatio > 0', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const fn = vi
      .fn()
      .mockRejectedValueOnce({ code: 'ETIMEDOUT', message: 'timeout' })
      .mockResolvedValueOnce('ok');

    const promise = withRetry(fn, {
      label: 'Jitter API',
      maxAttempts: 2,
      initialDelayMs: 1000,
      jitterRatio: 0.2
    });

    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe('ok');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Retrying in 1100ms'));
  });

  it('does not retry non-retryable errors', async () => {
    const fn = vi.fn().mockRejectedValue({ response: { status: 400 }, message: 'Bad Request' });

    await expect(withRetry(fn, { label: 'Test API', maxAttempts: 3 })).rejects.toMatchObject({
      response: { status: 400 }
    });

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('throws the final error after exhausting all attempts', async () => {
    vi.useFakeTimers();
    const fn = vi.fn().mockRejectedValue({ code: 'ECONNRESET', message: 'socket hang up' });

    const promise = withRetry(fn, {
      label: 'Test API',
      maxAttempts: 3,
      initialDelayMs: 100,
      jitterRatio: 0
    });
    const assertion = expect(promise).rejects.toMatchObject({ code: 'ECONNRESET' });

    await vi.runAllTimersAsync();
    await assertion;
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

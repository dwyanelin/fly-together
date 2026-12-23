import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendFlexMessage, sendLineMessage } from '../../src/services/linemessaging.js';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('linemessaging', () => {
  it('skips sending and warns when channelAccessToken is empty', async () => {
    await sendLineMessage('', 'Hello');
    await sendFlexMessage('', { type: 'flex' });

    expect(mockedAxios.post).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it('broadcasts text message with X-Line-Retry-Key when userId is not provided', async () => {
    mockedAxios.post.mockResolvedValueOnce({ status: 200, data: {} });

    await sendLineMessage('token-123', '便宜機票來囉');

    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/message/broadcast',
      { messages: [{ type: 'text', text: '便宜機票來囉' }] },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-123',
          'X-Line-Retry-Key': expect.stringMatching(/^[0-9a-f-]{36}$/i)
        },
        timeout: 15000
      }
    );
  });

  it('pushes text message to a specific user when userId is provided', async () => {
    mockedAxios.post.mockResolvedValueOnce({ status: 200, data: {} });

    await sendLineMessage('token-123', '測試訊息', 'U12345');

    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/message/push',
      { to: 'U12345', messages: [{ type: 'text', text: '測試訊息' }] },
      expect.objectContaining({ timeout: 15000 })
    );
  });

  it('broadcasts flex message when userId is omitted or empty', async () => {
    mockedAxios.post.mockResolvedValueOnce({ status: 200, data: {} });
    const flex = { type: 'flex', altText: 'Flights', contents: {} };

    await sendFlexMessage('token-abc', flex, '');

    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/message/broadcast',
      { messages: [flex] },
      expect.any(Object)
    );
  });

  it('pushes flex message when userId is provided', async () => {
    mockedAxios.post.mockResolvedValueOnce({ status: 200, data: {} });
    const flex = { type: 'flex', altText: 'Flights', contents: {} };

    await sendFlexMessage('token-abc', flex, 'U99999');

    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/message/push',
      { to: 'U99999', messages: [flex] },
      expect.any(Object)
    );
  });

  it('retries on transient failure with the same X-Line-Retry-Key and succeeds', async () => {
    vi.useFakeTimers();
    mockedAxios.post
      .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' })
      .mockRejectedValueOnce({ response: { status: 503 }, message: 'Service Unavailable' })
      .mockResolvedValueOnce({ status: 200, data: {} });

    const promise = sendFlexMessage('token-abc', { type: 'flex' });
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();

    expect(mockedAxios.post).toHaveBeenCalledTimes(3);
    const getRetryKey = (callIndex: number) =>
      (
        mockedAxios.post.mock.calls[callIndex]?.[2]?.headers as Record<string, string> | undefined
      )?.['X-Line-Retry-Key'];
    const key1 = getRetryKey(0);
    const key2 = getRetryKey(1);
    const key3 = getRetryKey(2);
    expect(key1).toBeTruthy();
    expect(key1).toBe(key2);
    expect(key2).toBe(key3);
  });

  it('treats HTTP 409 on a retry attempt as already accepted (idempotent success)', async () => {
    vi.useFakeTimers();
    mockedAxios.post
      .mockRejectedValueOnce({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' })
      .mockRejectedValueOnce({
        response: { status: 409, data: { message: 'Already accepted' } },
        message: 'Conflict'
      });

    const promise = sendFlexMessage('token-abc', { type: 'flex' }, 'U12345');
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBeUndefined();

    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('HTTP 409'));
  });

  it('throws detailed error with response message on LINE API failure', async () => {
    mockedAxios.post.mockRejectedValueOnce({
      response: { status: 401, data: { message: 'Invalid token' } },
      message: 'Request failed with status code 401'
    });

    await expect(sendFlexMessage('bad-token', { type: 'flex' })).rejects.toThrow(
      'Failed to send LINE broadcast message: HTTP 401: Invalid token'
    );
  });

  it('throws formatted error when no response data is present', async () => {
    mockedAxios.post.mockRejectedValueOnce(new Error('ETIMEDOUT'));

    await expect(sendLineMessage('token-123', 'hi', 'U123')).rejects.toThrow(
      'Failed to send LINE push message: ETIMEDOUT'
    );
  });
});

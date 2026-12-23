import { randomUUID } from 'node:crypto';
import axios from 'axios';
import { formatErrorSummary, isRetryableHttpError, withRetry } from '../utils/http.js';

const BROADCAST_URL = 'https://api.line.me/v2/bot/message/broadcast';
const PUSH_URL = 'https://api.line.me/v2/bot/message/push';

const LINE_TIMEOUT_MS = 15000;
const LINE_MAX_ATTEMPTS = 4; // 1 initial + 3 retries
const LINE_INITIAL_DELAY_MS = 1000;

function makeHeaders(token: string, retryKey: string) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    'X-Line-Retry-Key': retryKey
  };
}

// When userId is provided, push to that single user (ideal for testing to your
// own account); otherwise broadcast to all friends of the Official Account.
async function sendMessages(
  channelAccessToken: string,
  messages: object[],
  userId?: string
): Promise<void> {
  if (!channelAccessToken) {
    console.warn('LINE Channel Access Token not provided; skipping notification.');
    return;
  }

  const usePush = !!userId;
  const mode = usePush ? 'push' : 'broadcast';
  const url = usePush ? PUSH_URL : BROADCAST_URL;
  const body = usePush ? { to: userId, messages } : { messages };
  // Reuse the same X-Line-Retry-Key across retry attempts so LINE guarantees
  // at-most-once delivery even if a previous attempt timed out after being accepted.
  const headers = makeHeaders(channelAccessToken, randomUUID());

  try {
    await withRetry(
      async attempt => {
        try {
          await axios.post(url, body, { headers, timeout: LINE_TIMEOUT_MS });
        } catch (error: unknown) {
          const status = (error as { response?: { status?: number } })?.response?.status;
          if (attempt > 1 && status === 409) {
            console.log(
              `LINE ${mode} message already accepted on a previous attempt (HTTP 409); treating as success.`
            );
            return;
          }
          throw error;
        }
      },
      {
        label: `LINE ${mode} API`,
        maxAttempts: LINE_MAX_ATTEMPTS,
        initialDelayMs: LINE_INITIAL_DELAY_MS,
        isRetryable: error => isRetryableHttpError(error, { retryOn429: true })
      }
    );
    console.log(`LINE ${usePush ? `push (to ${userId})` : 'broadcast'} message sent successfully.`);
  } catch (error) {
    throw new Error(`Failed to send LINE ${mode} message: ${formatErrorSummary(error)}`);
  }
}

export async function sendLineMessage(
  channelAccessToken: string,
  text: string,
  userId?: string
): Promise<void> {
  await sendMessages(channelAccessToken, [{ type: 'text', text }], userId);
}

export async function sendFlexMessage(
  channelAccessToken: string,
  flexMessage: object,
  userId?: string
): Promise<void> {
  await sendMessages(channelAccessToken, [flexMessage], userId);
}

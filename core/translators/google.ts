import type { TargetLang } from '../messaging';

const GOOGLE_TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const REQUEST_TIMEOUT_MS = 15000;
export const DEFAULT_RETRY_DELAYS_MS = [1000, 2000] as const;

export interface GoogleTranslateOptions {
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(error: unknown): boolean {
  if (error instanceof HttpStatusError) {
    return error.status === 429 || error.status >= 500;
  }
  return true;
}

async function withRetry<T>(
  operation: () => Promise<T>,
  retryDelaysMs: readonly number[],
  sleep: (ms: number) => Promise<void>
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const delay = retryDelaysMs[attempt];
      if (delay === undefined || !isRetryableError(error)) {
        break;
      }
      await sleep(delay);
    }
  }

  throw lastError;
}

async function fetchGoogleTranslationRaw(
  queryText: string,
  targetLang: TargetLang,
  timeoutMs: number
): Promise<string> {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: targetLang,
    dt: 't',
    q: queryText,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${GOOGLE_TRANSLATE_ENDPOINT}?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new HttpStatusError(response.status, `Google Translate HTTP ${response.status}`);
    }

    const payload: unknown = await response.json();
    const translated = parseGoogleTranslatePayload(payload);

    if (!translated) {
      throw new Error('Google Translate returned empty translation');
    }

    return translated;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Call the Google Translate public endpoint with backoff retries on 429 / transient failures.
 */
export async function translateWithGoogle(
  text: string,
  targetLang: TargetLang,
  options: GoogleTranslateOptions = {}
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }

  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  return withRetry(
    () => fetchGoogleTranslationRaw(trimmed, targetLang, timeoutMs),
    retryDelaysMs,
    sleep
  );
}

/**
 * Merge multiple single-line texts into one request. Returns `null` if the returned
 * line count mismatches the input count so callers can safely fall back to single mode.
 */
export async function translateBatchRawWithGoogle(
  texts: string[],
  targetLang: TargetLang,
  options: GoogleTranslateOptions = {}
): Promise<string[] | null> {
  if (texts.length === 0) {
    return [];
  }

  const firstText = texts[0];
  if (texts.length === 1 && firstText !== undefined) {
    return [await translateWithGoogle(firstText, targetLang, options)];
  }

  const normalized = texts.map((item) => item.replace(/\r?\n+/g, ' ').trim());
  const joined = normalized.join('\n');

  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const translatedJoined = await withRetry(
    () => fetchGoogleTranslationRaw(joined, targetLang, timeoutMs),
    retryDelaysMs,
    sleep
  );

  const segments = translatedJoined.split(/\r?\n/).map((line) => line.trim());
  if (segments.length !== normalized.length || segments.some((line) => line.length === 0)) {
    return null;
  }

  return segments;
}

function parseGoogleTranslatePayload(payload: unknown): string {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    return '';
  }

  const segments = payload[0] as unknown[];
  const parts: string[] = [];

  for (const segment of segments) {
    if (Array.isArray(segment) && typeof segment[0] === 'string') {
      parts.push(segment[0]);
    }
  }

  return parts.join('').trim();
}

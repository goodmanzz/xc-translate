import type { TargetLang } from '../messaging';
import {
  DEFAULT_RETRY_DELAYS_MS,
  defaultSleep,
  HttpStatusError,
  ResponseFormatError,
  withRetry,
  withTimeoutSignal,
  type RetryOptions,
  type Translator,
} from './base';

const GOOGLE_TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const REQUEST_TIMEOUT_MS = 15000;

export { HttpStatusError, DEFAULT_RETRY_DELAYS_MS };
export type GoogleTranslateOptions = RetryOptions;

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

  const timeoutMessage = `Google 翻译请求超时（${Math.round(timeoutMs / 1000)}s），请检查网络或代理设置`;

  return withTimeoutSignal(timeoutMs, timeoutMessage, async (signal) => {
    const response = await fetch(`${GOOGLE_TRANSLATE_ENDPOINT}?${params.toString()}`, {
      method: 'GET',
      signal,
    });

    if (!response.ok) {
      throw new HttpStatusError(response.status, `Google Translate HTTP ${response.status}`);
    }

    const payload: unknown = await response.json();
    const translated = parseGoogleTranslatePayload(payload);

    if (!translated) {
      throw new ResponseFormatError('Google Translate returned empty translation');
    }

    return translated;
  });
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

export class GoogleTranslator implements Translator {
  readonly id = 'google' as const;
  readonly model = 'gtx';
  readonly cacheScope = 'google\u0000gtx';
  private readonly options: GoogleTranslateOptions;

  constructor(options: GoogleTranslateOptions = {}) {
    this.options = options;
  }

  translateSingle(text: string, targetLang: TargetLang): Promise<string> {
    return translateWithGoogle(text, targetLang, this.options);
  }

  translateBatchRaw(texts: string[], targetLang: TargetLang): Promise<string[] | null> {
    return translateBatchRawWithGoogle(texts, targetLang, this.options);
  }
}

import type { TargetLang } from '../messaging';

const GOOGLE_TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
const REQUEST_TIMEOUT_MS = 15000;

/**
 * Call the Google Translate public endpoint via the extension background script.
 */
export async function translateWithGoogle(text: string, targetLang: TargetLang): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }

  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: targetLang,
    dt: 't',
    q: trimmed,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${GOOGLE_TRANSLATE_ENDPOINT}?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Google Translate HTTP ${response.status}`);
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

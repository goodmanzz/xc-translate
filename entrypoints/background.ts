import type { ContentToBackgroundMessage, TranslateTextResponse } from '../core/messaging';
import { translateWithGoogle } from '../core/translators/google';

function isTranslateTextMessage(msg: unknown): msg is ContentToBackgroundMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === 'TRANSLATE_TEXT' &&
    typeof (msg as { text?: unknown }).text === 'string' &&
    typeof (msg as { targetLang?: unknown }).targetLang === 'string'
  );
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isTranslateTextMessage(message)) {
      return;
    }

    void (async () => {
      try {
        const translatedText = await translateWithGoogle(message.text, message.targetLang);
        const response: TranslateTextResponse = { ok: true, translatedText };
        sendResponse(response);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Translation request failed';
        const response: TranslateTextResponse = { ok: false, error: errorMessage };
        sendResponse(response);
      }
    })();

    return true;
  });
});

import type {
  ContentToBackgroundMessage,
  TranslateBatchResponse,
  TranslateTextResponse,
} from '../core/messaging';
import { TranslationService } from '../core/translators/service';

function isBackgroundMessage(msg: unknown): msg is ContentToBackgroundMessage {
  if (typeof msg !== 'object' || msg === null) {
    return false;
  }

  const candidate = msg as { type?: unknown; targetLang?: unknown; text?: unknown; texts?: unknown };
  if (typeof candidate.targetLang !== 'string') {
    return false;
  }

  if (candidate.type === 'TRANSLATE_TEXT') {
    return typeof candidate.text === 'string';
  }

  if (candidate.type === 'TRANSLATE_BATCH') {
    return (
      Array.isArray(candidate.texts) &&
      candidate.texts.every((item) => typeof item === 'string')
    );
  }

  return false;
}

export default defineBackground(() => {
  const service = new TranslationService();

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isBackgroundMessage(message)) {
      return;
    }

    if (message.type === 'TRANSLATE_TEXT') {
      void (async () => {
        try {
          const translatedText = await service.translateSingle(message.text, message.targetLang);
          const response: TranslateTextResponse = { ok: true, translatedText };
          sendResponse(response);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Translation request failed';
          const response: TranslateTextResponse = { ok: false, error: errorMessage };
          sendResponse(response);
        }
      })();
      return true;
    }

    if (message.type === 'TRANSLATE_BATCH') {
      void (async () => {
        try {
          const results = await service.translateBatch(message.texts, message.targetLang);
          const response: TranslateBatchResponse = { ok: true, results };
          sendResponse(response);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Batch translation failed';
          const response: TranslateBatchResponse = { ok: false, error: errorMessage };
          sendResponse(response);
        }
      })();
      return true;
    }
  });
});

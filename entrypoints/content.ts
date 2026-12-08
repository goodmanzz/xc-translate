import { extractTranslatableBlocks } from '../core/dom/extractor';
import {
  applyTranslationResult,
  hasTranslatedNodes,
  removeTranslationPlaceholder,
  restoreTranslations,
  showTranslationPlaceholder,
} from '../core/dom/renderer';
import { ViewportTranslationScheduler } from '../core/dom/scheduler';
import type {
  ContentToBackgroundMessage,
  PopupToContentMessage,
  RestorePageResponse,
  TargetLang,
  TranslateBatchItemResult,
  TranslateBatchResponse,
  TranslatePageResponse,
  TranslationStatusResponse,
} from '../core/messaging';

function isPopupMessage(msg: unknown): msg is PopupToContentMessage {
  if (typeof msg !== 'object' || msg === null) {
    return false;
  }
  const type = (msg as { type?: unknown }).type;
  return type === 'GET_TRANSLATION_STATUS' || type === 'TRANSLATE_PAGE' || type === 'RESTORE_PAGE';
}

async function requestBatchTranslation(
  texts: string[],
  targetLang: TargetLang
): Promise<TranslateBatchItemResult[]> {
  const payload: ContentToBackgroundMessage = {
    type: 'TRANSLATE_BATCH',
    texts,
    targetLang,
  };

  const response = (await browser.runtime.sendMessage(payload)) as TranslateBatchResponse | undefined;
  if (!response || !response.ok) {
    throw new Error(response?.error ?? 'No response from background proxy');
  }

  return response.results;
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main() {
    let activeScheduler: ViewportTranslationScheduler | null = null;
    let sessionId = 0;

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isPopupMessage(message)) {
        return;
      }

      if (message.type === 'GET_TRANSLATION_STATUS') {
        const status: TranslationStatusResponse = {
          ok: true,
          isTranslated: hasTranslatedNodes(),
          isTranslating: activeScheduler?.isActive() ?? false,
        };
        sendResponse(status);
        return;
      }

      if (message.type === 'RESTORE_PAGE') {
        sessionId += 1;
        activeScheduler?.stop();
        activeScheduler = null;
        const removedCount = restoreTranslations();
        const response: RestorePageResponse = {
          ok: true,
          removedCount,
        };
        sendResponse(response);
        return;
      }

      if (message.type === 'TRANSLATE_PAGE') {
        try {
          sessionId += 1;
          const activeSession = sessionId;

          activeScheduler?.stop();
          activeScheduler = null;
          restoreTranslations();

          const root = document.body ?? document.documentElement;
          const blocks = extractTranslatableBlocks(root);

          if (blocks.length > 0) {
            const scheduler = new ViewportTranslationScheduler({
              blocks,
              preloadMarginPx: 600,
              batchDebounceMs: 100,
              maxBatchItems: 10,
              maxBatchChars: 1500,
              translateBatch: async (texts) => {
                const results = await requestBatchTranslation(texts, message.targetLang);
                if (activeSession !== sessionId) {
                  throw new Error('Translation session invalidated');
                }
                return results;
              },
              onQueued: (block) => {
                if (activeSession === sessionId) {
                  showTranslationPlaceholder(block.element);
                }
              },
              onTranslated: (block, translated) => {
                if (activeSession === sessionId) {
                  applyTranslationResult(block.element, translated);
                }
              },
              onFailed: (block) => {
                if (activeSession === sessionId) {
                  removeTranslationPlaceholder(block.element);
                }
              },
            });
            activeScheduler = scheduler;
            scheduler.start();
          }

          const response: TranslatePageResponse = {
            ok: true,
            totalBlocks: blocks.length,
          };
          sendResponse(response);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Failed to translate page';
          const response: TranslatePageResponse = {
            ok: false,
            error: errorMessage,
          };
          sendResponse(response);
        }
      }
    });
  },
});

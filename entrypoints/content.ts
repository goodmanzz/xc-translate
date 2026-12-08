import { extractTranslatableBlocks } from '../core/dom/extractor';
import {
  appendTranslationNode,
  hasTranslatedNodes,
  restoreTranslations,
} from '../core/dom/renderer';
import { ViewportTranslationScheduler } from '../core/dom/scheduler';
import type {
  ContentToBackgroundMessage,
  PopupToContentMessage,
  RestorePageResponse,
  TargetLang,
  TranslatePageResponse,
  TranslateTextResponse,
  TranslationStatusResponse,
} from '../core/messaging';

function isPopupMessage(msg: unknown): msg is PopupToContentMessage {
  if (typeof msg !== 'object' || msg === null) {
    return false;
  }
  const type = (msg as { type?: unknown }).type;
  return type === 'GET_TRANSLATION_STATUS' || type === 'TRANSLATE_PAGE' || type === 'RESTORE_PAGE';
}

async function requestTranslation(text: string, targetLang: TargetLang): Promise<string> {
  const payload: ContentToBackgroundMessage = {
    type: 'TRANSLATE_TEXT',
    text,
    targetLang,
  };

  const response = (await browser.runtime.sendMessage(payload)) as TranslateTextResponse | undefined;
  if (!response || !response.ok) {
    throw new Error(response?.error ?? 'No response from background proxy');
  }

  return response.translatedText;
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  main() {
    let activeScheduler: ViewportTranslationScheduler | null = null;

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
          activeScheduler?.stop();
          activeScheduler = null;
          restoreTranslations();

          const root = document.body ?? document.documentElement;
          const blocks = extractTranslatableBlocks(root);

          if (blocks.length > 0) {
            const scheduler = new ViewportTranslationScheduler({
              blocks,
              translate: (text) => requestTranslation(text, message.targetLang),
              onTranslated: (block, translated) => {
                appendTranslationNode(block.element, translated);
              },
              concurrency: 4,
              preloadMarginPx: 250,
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

import '../core/dom/trans.css';
import {
  CONFIG_STORAGE_KEY,
  isDomainBlacklisted,
  loadConfig,
  normalizeConfig,
  type ExtensionConfig,
} from '../core/config';
import { extractTranslatableBlocks } from '../core/dom/extractor';
import {
  applyTranslationResult,
  hasTranslatedNodes,
  removeTranslationPlaceholder,
  restoreTranslations,
  showTranslationPlaceholder,
  updateTranslationStyles,
} from '../core/dom/renderer';
import { ViewportTranslationScheduler } from '../core/dom/scheduler';
import type {
  ContentToBackgroundMessage,
  PopupToContentMessage,
  RestorePageResponse,
  TargetLang,
  ToggleTranslateResponse,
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
  return (
    type === 'GET_TRANSLATION_STATUS' ||
    type === 'TRANSLATE_PAGE' ||
    type === 'RESTORE_PAGE' ||
    type === 'TOGGLE_TRANSLATE'
  );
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
    let currentConfig: ExtensionConfig | null = null;

    const getLatestConfig = async (): Promise<ExtensionConfig> => {
      currentConfig = await loadConfig();
      return currentConfig;
    };

    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[CONFIG_STORAGE_KEY]) {
        return;
      }
      currentConfig = normalizeConfig(changes[CONFIG_STORAGE_KEY].newValue);
      updateTranslationStyles(currentConfig.translationStyle);
    });

    const stopAndRestore = (): number => {
      sessionId += 1;
      activeScheduler?.stop();
      activeScheduler = null;
      return restoreTranslations();
    };

    const startPageTranslation = (
      targetLang: TargetLang,
      config: ExtensionConfig
    ): number => {
      sessionId += 1;
      const activeSession = sessionId;

      activeScheduler?.stop();
      activeScheduler = null;
      restoreTranslations();

      const root = document.body ?? document.documentElement;
      const blocks = extractTranslatableBlocks(root, {
        hostname: window.location.hostname,
      });

      if (blocks.length > 0) {
        const isOpenAI = config.engine === 'openai';
        const scheduler = new ViewportTranslationScheduler({
          blocks,
          preloadMarginPx: 600,
          batchDebounceMs: 100,
          maxBatchItems: isOpenAI ? 5 : 10,
          maxBatchChars: isOpenAI ? 800 : 1500,
          translateBatch: async (texts) => {
            const results = await requestBatchTranslation(texts, targetLang);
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
              const style = currentConfig?.translationStyle ?? config.translationStyle;
              applyTranslationResult(block.element, translated, style);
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

      return blocks.length;
    };

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isPopupMessage(message)) {
        return;
      }

      if (message.type === 'GET_TRANSLATION_STATUS') {
        void (async () => {
          const config = await getLatestConfig();
          const status: TranslationStatusResponse = {
            ok: true,
            isTranslated: hasTranslatedNodes(),
            isTranslating: activeScheduler?.isActive() ?? false,
            isBlacklisted: isDomainBlacklisted(window.location.hostname, config.blacklist),
          };
          sendResponse(status);
        })();
        return true;
      }

      if (message.type === 'RESTORE_PAGE') {
        const removedCount = stopAndRestore();
        const response: RestorePageResponse = {
          ok: true,
          removedCount,
        };
        sendResponse(response);
        return;
      }

      if (message.type === 'TRANSLATE_PAGE') {
        void (async () => {
          try {
            const config = await getLatestConfig();
            if (isDomainBlacklisted(window.location.hostname, config.blacklist)) {
              const response: TranslatePageResponse = {
                ok: false,
                error: '当前域名已加入黑名单',
              };
              sendResponse(response);
              return;
            }

            const totalBlocks = startPageTranslation(message.targetLang, config);
            const response: TranslatePageResponse = {
              ok: true,
              totalBlocks,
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
        })();
        return true;
      }

      if (message.type === 'TOGGLE_TRANSLATE') {
        void (async () => {
          const config = await getLatestConfig();
          if (isDomainBlacklisted(window.location.hostname, config.blacklist)) {
            const response: ToggleTranslateResponse = {
              ok: true,
              action: 'ignored',
            };
            sendResponse(response);
            return;
          }

          if (hasTranslatedNodes() || activeScheduler?.isActive()) {
            stopAndRestore();
            const response: ToggleTranslateResponse = {
              ok: true,
              action: 'restored',
            };
            sendResponse(response);
            return;
          }

          startPageTranslation(message.targetLang ?? config.targetLang, config);
          const response: ToggleTranslateResponse = {
            ok: true,
            action: 'translated',
          };
          sendResponse(response);
        })();
        return true;
      }
    });
  },
});

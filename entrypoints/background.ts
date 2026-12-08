import {
  CONFIG_STORAGE_KEY,
  getActiveOpenAIProfile,
  isUrlBlacklisted,
  loadConfig,
  normalizeConfig,
  type ExtensionConfig,
} from '../core/config';
import type {
  ContentToBackgroundMessage,
  OptionsToBackgroundMessage,
  PopupToContentMessage,
  TestConnectionResponse,
  TranslateBatchResponse,
  TranslateTextResponse,
} from '../core/messaging';
import type { Translator } from '../core/translators/base';
import { GoogleTranslator } from '../core/translators/google';
import { OPENAI_TEST_TIMEOUT_MS, OpenAITranslator } from '../core/translators/openai';
import { TranslationService } from '../core/translators/service';

type BackgroundIncomingMessage = ContentToBackgroundMessage | OptionsToBackgroundMessage;

function isBackgroundMessage(msg: unknown): msg is BackgroundIncomingMessage {
  if (typeof msg !== 'object' || msg === null) {
    return false;
  }

  const candidate = msg as {
    type?: unknown;
    targetLang?: unknown;
    text?: unknown;
    texts?: unknown;
    openai?: unknown;
  };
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

  if (candidate.type === 'TEST_OPENAI_CONNECTION') {
    return typeof candidate.openai === 'object' && candidate.openai !== null;
  }

  return false;
}

function createTranslator(config: ExtensionConfig): Translator {
  if (config.engine === 'openai') {
    return new OpenAITranslator(getActiveOpenAIProfile(config));
  }
  return new GoogleTranslator();
}

export default defineBackground(() => {
  const service = new TranslationService();
  let cachedConfig: ExtensionConfig | null = null;

  const getConfig = async (): Promise<ExtensionConfig> => {
    if (!cachedConfig) {
      cachedConfig = await loadConfig();
    }
    return cachedConfig;
  };

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[CONFIG_STORAGE_KEY]) {
      return;
    }
    cachedConfig = normalizeConfig(changes[CONFIG_STORAGE_KEY].newValue);
  });

  browser.commands.onCommand.addListener((command) => {
    if (command !== 'toggle-translate') {
      return;
    }

    void (async () => {
      try {
        const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
        if (typeof tab?.id !== 'number') {
          return;
        }

        const config = await getConfig();
        if (tab.url && isUrlBlacklisted(tab.url, config.blacklist)) {
          return;
        }

        const message: PopupToContentMessage = {
          type: 'TOGGLE_TRANSLATE',
          targetLang: config.targetLang,
        };
        await browser.tabs.sendMessage(tab.id, message);
      } catch {
        // Silently ignore restricted pages (chrome://, extension store) or tabs without content script.
      }
    })();
  });

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isBackgroundMessage(message)) {
      return;
    }

    if (message.type === 'TRANSLATE_TEXT') {
      void (async () => {
        try {
          const config = await getConfig();
          const translator = createTranslator(config);
          const translatedText = await service.translateSingle(
            message.text,
            message.targetLang,
            translator
          );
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
          const config = await getConfig();
          const translator = createTranslator(config);
          const results = await service.translateBatch(
            message.texts,
            message.targetLang,
            translator
          );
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

    if (message.type === 'TEST_OPENAI_CONNECTION') {
      void (async () => {
        try {
          const tester = new OpenAITranslator(message.openai, {
            retryDelaysMs: [],
            timeoutMs: OPENAI_TEST_TIMEOUT_MS,
          });
          const translatedText = await tester.translateSingle('Hello, world!', message.targetLang);
          const response: TestConnectionResponse = { ok: true, translatedText };
          sendResponse(response);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : '连接测试失败';
          const response: TestConnectionResponse = { ok: false, error: errorMessage };
          sendResponse(response);
        }
      })();
      return true;
    }
  });
});

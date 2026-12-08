export type TargetLang = 'zh-CN' | 'en' | 'ja';
export type EngineId = 'google' | 'openai';
export type TranslationStyle = 'subtle' | 'underline' | 'left-border';

export interface OpenAIConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
}

export interface OpenAIProfile extends OpenAIConfig {
  id: string;
  name: string;
}

export const DEFAULT_TARGET_LANG: TargetLang = 'zh-CN';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ code: TargetLang; label: string }> = [
  { code: 'zh-CN', label: '简体中文 (zh-CN)' },
  { code: 'en', label: 'English (en)' },
  { code: 'ja', label: '日本語 (ja)' },
];

export function isTargetLang(value: string): value is TargetLang {
  return value === 'zh-CN' || value === 'en' || value === 'ja';
}

export type PopupToContentMessage =
  | { type: 'GET_TRANSLATION_STATUS' }
  | { type: 'TRANSLATE_PAGE'; targetLang: TargetLang }
  | { type: 'RESTORE_PAGE' }
  | { type: 'TOGGLE_TRANSLATE'; targetLang?: TargetLang };

export type ContentToBackgroundMessage =
  | {
      type: 'TRANSLATE_TEXT';
      text: string;
      targetLang: TargetLang;
    }
  | {
      type: 'TRANSLATE_BATCH';
      texts: string[];
      targetLang: TargetLang;
    };

export type OptionsToBackgroundMessage = {
  type: 'TEST_OPENAI_CONNECTION';
  openai: OpenAIConfig;
  targetLang: TargetLang;
};

export type RuntimeMessage =
  | PopupToContentMessage
  | ContentToBackgroundMessage
  | OptionsToBackgroundMessage;

export type TranslationStatusResponse = {
  ok: true;
  isTranslated: boolean;
  isTranslating: boolean;
  isBlacklisted: boolean;
};

export type TranslatePageResponse =
  | {
      ok: true;
      totalBlocks: number;
    }
  | {
      ok: false;
      error: string;
    };

export type RestorePageResponse = {
  ok: true;
  removedCount: number;
};

export type ToggleTranslateResponse = {
  ok: true;
  action: 'translated' | 'restored' | 'ignored';
};

export type TranslateTextResponse =
  | {
      ok: true;
      translatedText: string;
    }
  | {
      ok: false;
      error: string;
    };

export type TranslateBatchItemResult =
  | {
      ok: true;
      translatedText: string;
    }
  | {
      ok: false;
      error: string;
    };

export type TranslateBatchResponse =
  | {
      ok: true;
      results: TranslateBatchItemResult[];
    }
  | {
      ok: false;
      error: string;
    };

export type TestConnectionResponse =
  | {
      ok: true;
      translatedText: string;
    }
  | {
      ok: false;
      error: string;
    };

import { browser } from 'wxt/browser';
import {
  DEFAULT_TARGET_LANG,
  isTargetLang,
  type EngineId,
  type OpenAIConfig,
  type TargetLang,
  type TranslationStyle,
} from './messaging';

export const CONFIG_STORAGE_KEY = 'xc_translate_config';

export const DEFAULT_SYSTEM_PROMPT =
  'You are a concise, accurate translator. Translate the user text into the requested target language. Output ONLY the translated text with no explanations, notes, prefixes, suffixes, or extra quotes.';

export interface ExtensionConfig {
  engine: EngineId;
  openai: OpenAIConfig;
  targetLang: TargetLang;
  translationStyle: TranslationStyle;
  blacklist: string[];
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  engine: 'google',
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
  },
  targetLang: DEFAULT_TARGET_LANG,
  translationStyle: 'subtle',
  blacklist: [],
};

export interface StorageAreaLike {
  get(keys: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

function getDefaultStorageArea(): StorageAreaLike {
  return browser.storage.local as unknown as StorageAreaLike;
}

export function isEngineId(value: unknown): value is EngineId {
  return value === 'google' || value === 'openai';
}

export function isTranslationStyle(value: unknown): value is TranslationStyle {
  return value === 'subtle' || value === 'underline' || value === 'left-border';
}

/**
 * Parse newline-separated domain entries and normalize hostnames.
 */
export function parseBlacklistText(raw: string): string[] {
  const seen = new Set<string>();
  const domains: string[] = [];

  for (const line of raw.split(/[\r\n]+/)) {
    const normalized = normalizeDomainEntry(line);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      domains.push(normalized);
    }
  }

  return domains;
}

export function formatBlacklistText(blacklist: readonly string[]): string {
  return blacklist.join('\n');
}

function normalizeDomainEntry(raw: string): string {
  let entry = raw.trim().toLowerCase();
  if (!entry) {
    return '';
  }

  entry = entry.replace(/^[a-z]+:\/\//, '');
  const slashIndex = entry.indexOf('/');
  if (slashIndex !== -1) {
    entry = entry.slice(0, slashIndex);
  }
  const colonIndex = entry.indexOf(':');
  if (colonIndex !== -1) {
    entry = entry.slice(0, colonIndex);
  }
  entry = entry.replace(/^\*+\./, '').replace(/^\.+|\.+$/g, '');
  return entry;
}

/**
 * Match exact domain or any subdomain (e.g. `github.com` matches `docs.github.com`,
 * while not matching `notgithub.com`).
 */
export function isDomainBlacklisted(hostname: string, blacklist: readonly string[]): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!host) {
    return false;
  }

  for (const rawDomain of blacklist) {
    const domain = normalizeDomainEntry(rawDomain);
    if (!domain) {
      continue;
    }
    if (host === domain || host.endsWith(`.${domain}`)) {
      return true;
    }
  }

  return false;
}

export function isUrlBlacklisted(url: string, blacklist: readonly string[]): boolean {
  try {
    const parsed = new URL(url);
    return isDomainBlacklisted(parsed.hostname, blacklist);
  } catch {
    return false;
  }
}

export function normalizeConfig(raw: unknown): ExtensionConfig {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const rawOpenAI = (
    typeof input.openai === 'object' && input.openai !== null ? input.openai : {}
  ) as Record<string, unknown>;

  const engine: EngineId = isEngineId(input.engine) ? input.engine : DEFAULT_CONFIG.engine;
  const targetLang: TargetLang =
    typeof input.targetLang === 'string' && isTargetLang(input.targetLang)
      ? input.targetLang
      : DEFAULT_CONFIG.targetLang;
  const translationStyle: TranslationStyle = isTranslationStyle(input.translationStyle)
    ? input.translationStyle
    : DEFAULT_CONFIG.translationStyle;

  const baseUrl =
    typeof rawOpenAI.baseUrl === 'string' && rawOpenAI.baseUrl.trim()
      ? rawOpenAI.baseUrl.trim()
      : DEFAULT_CONFIG.openai.baseUrl;
  const apiKey = typeof rawOpenAI.apiKey === 'string' ? rawOpenAI.apiKey.trim() : '';
  const model =
    typeof rawOpenAI.model === 'string' && rawOpenAI.model.trim()
      ? rawOpenAI.model.trim()
      : DEFAULT_CONFIG.openai.model;
  const systemPrompt =
    typeof rawOpenAI.systemPrompt === 'string' && rawOpenAI.systemPrompt.trim()
      ? rawOpenAI.systemPrompt.trim()
      : DEFAULT_CONFIG.openai.systemPrompt;

  const blacklist = Array.isArray(input.blacklist)
    ? parseBlacklistText(
        input.blacklist.filter((item): item is string => typeof item === 'string').join('\n')
      )
    : [];

  return {
    engine,
    openai: {
      baseUrl,
      apiKey,
      model,
      systemPrompt,
    },
    targetLang,
    translationStyle,
    blacklist,
  };
}

export async function loadConfig(storage: StorageAreaLike = getDefaultStorageArea()): Promise<ExtensionConfig> {
  try {
    const stored = await storage.get(CONFIG_STORAGE_KEY);
    return normalizeConfig(stored?.[CONFIG_STORAGE_KEY]);
  } catch {
    return normalizeConfig(null);
  }
}

export async function saveConfig(
  config: ExtensionConfig,
  storage: StorageAreaLike = getDefaultStorageArea()
): Promise<ExtensionConfig> {
  const normalized = normalizeConfig(config);
  await storage.set({ [CONFIG_STORAGE_KEY]: normalized });
  return normalized;
}

import { browser } from 'wxt/browser';
import {
  DEFAULT_TARGET_LANG,
  isTargetLang,
  type EngineId,
  type OpenAIProfile,
  type TargetLang,
  type TranslationStyle,
} from './messaging';

export const CONFIG_STORAGE_KEY = 'xc_translate_config';
export const DEFAULT_PROFILE_ID = 'default';
export const DEFAULT_PROFILE_NAME = '默认配置';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const DEFAULT_SYSTEM_PROMPT =
  'You are a concise, accurate translator. Translate the user text into the requested target language. Output ONLY the translated text with no explanations, notes, prefixes, suffixes, or extra quotes.';

export interface ExtensionConfig {
  engine: EngineId;
  openaiProfiles: OpenAIProfile[];
  activeProfileId: string;
  targetLang: TargetLang;
  translationStyle: TranslationStyle;
  blacklist: string[];
}

export function createDefaultOpenAIProfile(overrides: Partial<OpenAIProfile> = {}): OpenAIProfile {
  return {
    id: overrides.id?.trim() || DEFAULT_PROFILE_ID,
    name: overrides.name?.trim() || DEFAULT_PROFILE_NAME,
    baseUrl: overrides.baseUrl !== undefined ? overrides.baseUrl.trim() : DEFAULT_OPENAI_BASE_URL,
    apiKey: overrides.apiKey !== undefined ? overrides.apiKey.trim() : '',
    model: overrides.model !== undefined ? overrides.model.trim() : DEFAULT_OPENAI_MODEL,
    systemPrompt: overrides.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT,
  };
}

export const DEFAULT_CONFIG: ExtensionConfig = {
  engine: 'google',
  openaiProfiles: [createDefaultOpenAIProfile()],
  activeProfileId: DEFAULT_PROFILE_ID,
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

export function generateProfileId(existingIds?: ReadonlySet<string>): string {
  let id = '';
  do {
    id = `profile_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  } while (existingIds?.has(id));
  return id;
}

export function createBlankOpenAIProfile(existingProfiles: readonly OpenAIProfile[]): OpenAIProfile {
  const usedIds = new Set(existingProfiles.map((p) => p.id));
  const usedNames = new Set(existingProfiles.map((p) => p.name.trim()));

  let index = Math.max(2, existingProfiles.length + 1);
  while (usedNames.has(`配置 ${index}`)) {
    index += 1;
  }

  return {
    id: generateProfileId(usedIds),
    name: `配置 ${index}`,
    baseUrl: '',
    apiKey: '',
    model: '',
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
  };
}

export function getActiveOpenAIProfile(config: ExtensionConfig): OpenAIProfile {
  return (
    config.openaiProfiles.find((profile) => profile.id === config.activeProfileId) ??
    config.openaiProfiles[0] ??
    createDefaultOpenAIProfile()
  );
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

function normalizeProfileEntry(
  raw: unknown,
  fallbackName: string,
  usedIds: Set<string>,
  applyEndpointDefaults: boolean
): OpenAIProfile {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const rawId = typeof input.id === 'string' ? input.id.trim() : '';
  const id = rawId && !usedIds.has(rawId) ? rawId : generateProfileId(usedIds);
  usedIds.add(id);

  const name =
    typeof input.name === 'string' && input.name.trim() ? input.name.trim() : fallbackName;
  const rawBaseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const baseUrl =
    rawBaseUrl || (applyEndpointDefaults ? DEFAULT_OPENAI_BASE_URL : '');
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const rawModel = typeof input.model === 'string' ? input.model.trim() : '';
  const model = rawModel || (applyEndpointDefaults ? DEFAULT_OPENAI_MODEL : '');
  const systemPrompt =
    typeof input.systemPrompt === 'string' && input.systemPrompt.trim()
      ? input.systemPrompt.trim()
      : DEFAULT_SYSTEM_PROMPT;

  return {
    id,
    name,
    baseUrl,
    apiKey,
    model,
    systemPrompt,
  };
}

function isLegacyConfigObject(raw: unknown): raw is Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    !Array.isArray(obj.openaiProfiles) &&
    typeof obj.openai === 'object' &&
    obj.openai !== null
  );
}

export function normalizeConfig(raw: unknown): ExtensionConfig {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  const engine: EngineId = isEngineId(input.engine) ? input.engine : DEFAULT_CONFIG.engine;
  const targetLang: TargetLang =
    typeof input.targetLang === 'string' && isTargetLang(input.targetLang)
      ? input.targetLang
      : DEFAULT_CONFIG.targetLang;
  const translationStyle: TranslationStyle = isTranslationStyle(input.translationStyle)
    ? input.translationStyle
    : DEFAULT_CONFIG.translationStyle;

  const usedIds = new Set<string>();
  let openaiProfiles: OpenAIProfile[] = [];

  if (Array.isArray(input.openaiProfiles)) {
    openaiProfiles = input.openaiProfiles
      .filter((item) => typeof item === 'object' && item !== null)
      .map((item, idx) =>
        normalizeProfileEntry(
          item,
          idx === 0 ? DEFAULT_PROFILE_NAME : `配置 ${idx + 1}`,
          usedIds,
          false
        )
      );
  } else if (typeof input.openai === 'object' && input.openai !== null) {
    // Lossless migration from legacy single-object `openai` config.
    const legacy = input.openai as Record<string, unknown>;
    usedIds.add(DEFAULT_PROFILE_ID);
    openaiProfiles = [
      normalizeProfileEntry(
        {
          id: DEFAULT_PROFILE_ID,
          name: DEFAULT_PROFILE_NAME,
          baseUrl: legacy.baseUrl,
          apiKey: legacy.apiKey,
          model: legacy.model,
          systemPrompt: legacy.systemPrompt,
        },
        DEFAULT_PROFILE_NAME,
        new Set<string>(),
        true
      ),
    ];
  }

  if (openaiProfiles.length === 0) {
    openaiProfiles = [createDefaultOpenAIProfile()];
  }

  const rawActiveId =
    typeof input.activeProfileId === 'string' ? input.activeProfileId.trim() : '';
  const activeProfileId = openaiProfiles.some((p) => p.id === rawActiveId)
    ? rawActiveId
    : (openaiProfiles[0]?.id ?? DEFAULT_PROFILE_ID);

  const blacklist = Array.isArray(input.blacklist)
    ? parseBlacklistText(
        input.blacklist.filter((item): item is string => typeof item === 'string').join('\n')
      )
    : [];

  return {
    engine,
    openaiProfiles,
    activeProfileId,
    targetLang,
    translationStyle,
    blacklist,
  };
}

export async function loadConfig(
  storage: StorageAreaLike = getDefaultStorageArea()
): Promise<ExtensionConfig> {
  try {
    const stored = await storage.get(CONFIG_STORAGE_KEY);
    const rawConfig = stored?.[CONFIG_STORAGE_KEY];
    const normalized = normalizeConfig(rawConfig);

    if (isLegacyConfigObject(rawConfig)) {
      // Persist migrated profile structure cleanly so legacy format is upgraded in storage.
      try {
        await storage.set({ [CONFIG_STORAGE_KEY]: normalized });
      } catch {
        // Ignore write errors in read-only test mocks.
      }
    }

    return normalized;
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

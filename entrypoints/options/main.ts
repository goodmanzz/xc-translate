import {
  DEFAULT_CONFIG,
  DEFAULT_SYSTEM_PROMPT,
  formatBlacklistText,
  isEngineId,
  isTranslationStyle,
  loadConfig,
  parseBlacklistText,
  saveConfig,
  type ExtensionConfig,
} from '../../core/config';
import {
  DEFAULT_TARGET_LANG,
  isTargetLang,
  type OpenAIConfig,
  type OptionsToBackgroundMessage,
  type TargetLang,
  type TestConnectionResponse,
} from '../../core/messaging';

const form = document.getElementById('options-form') as HTMLFormElement;
const engineSelect = document.getElementById('engine') as HTMLSelectElement;
const openaiFields = document.getElementById('openai-fields') as HTMLDivElement;
const baseUrlInput = document.getElementById('openai-base-url') as HTMLInputElement;
const apiKeyInput = document.getElementById('openai-api-key') as HTMLInputElement;
const modelInput = document.getElementById('openai-model') as HTMLInputElement;
const promptInput = document.getElementById('openai-prompt') as HTMLTextAreaElement;
const testButton = document.getElementById('test-btn') as HTMLButtonElement;
const testResult = document.getElementById('test-result') as HTMLParagraphElement;
const targetLangSelect = document.getElementById('target-lang') as HTMLSelectElement;
const styleSelect = document.getElementById('translation-style') as HTMLSelectElement;
const blacklistInput = document.getElementById('blacklist') as HTMLTextAreaElement;
const saveButton = document.getElementById('save-btn') as HTMLButtonElement;
const saveStatus = document.getElementById('save-status') as HTMLParagraphElement;

let saveToastTimer: ReturnType<typeof setTimeout> | null = null;

function setHint(el: HTMLElement, message: string, tone: 'neutral' | 'success' | 'error' = 'neutral'): void {
  el.textContent = message;
  el.classList.remove('is-success', 'is-error');
  if (tone === 'success') {
    el.classList.add('is-success');
  } else if (tone === 'error') {
    el.classList.add('is-error');
  }
}

function toggleOpenAISection(): void {
  openaiFields.hidden = engineSelect.value !== 'openai';
}

function readOpenAIInputs(): OpenAIConfig {
  return {
    baseUrl: baseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    model: modelInput.value.trim(),
    systemPrompt: promptInput.value.trim() || DEFAULT_SYSTEM_PROMPT,
  };
}

function readFormConfig(): ExtensionConfig {
  const engine = isEngineId(engineSelect.value) ? engineSelect.value : DEFAULT_CONFIG.engine;
  const targetLang: TargetLang = isTargetLang(targetLangSelect.value)
    ? targetLangSelect.value
    : DEFAULT_TARGET_LANG;
  const translationStyle = isTranslationStyle(styleSelect.value)
    ? styleSelect.value
    : DEFAULT_CONFIG.translationStyle;

  return {
    engine,
    openai: readOpenAIInputs(),
    targetLang,
    translationStyle,
    blacklist: parseBlacklistText(blacklistInput.value),
  };
}

async function initOptions(): Promise<void> {
  const config = await loadConfig();

  engineSelect.value = config.engine;
  baseUrlInput.value = config.openai.baseUrl;
  apiKeyInput.value = config.openai.apiKey;
  modelInput.value = config.openai.model;
  promptInput.value = config.openai.systemPrompt;
  targetLangSelect.value = config.targetLang;
  styleSelect.value = config.translationStyle;
  blacklistInput.value = formatBlacklistText(config.blacklist);
  toggleOpenAISection();
}

engineSelect.addEventListener('change', () => {
  toggleOpenAISection();
  setHint(testResult, '');
});

testButton.addEventListener('click', () => {
  void handleTestConnection();
});

async function handleTestConnection(): Promise<void> {
  const openai = readOpenAIInputs();
  if (!openai.baseUrl) {
    setHint(testResult, '请填写 Base URL', 'error');
    return;
  }
  if (!openai.model) {
    setHint(testResult, '请填写 Model', 'error');
    return;
  }

  const targetLang: TargetLang = isTargetLang(targetLangSelect.value)
    ? targetLangSelect.value
    : DEFAULT_TARGET_LANG;

  testButton.disabled = true;
  setHint(testResult, '正在发送测试请求 ("Hello, world!")...');

  try {
    const payload: OptionsToBackgroundMessage = {
      type: 'TEST_OPENAI_CONNECTION',
      openai,
      targetLang,
    };
    const response = (await browser.runtime.sendMessage(payload)) as TestConnectionResponse | undefined;

    if (response?.ok) {
      setHint(testResult, `连接成功：${response.translatedText}`, 'success');
    } else {
      setHint(testResult, `连接失败：${response?.error ?? '未收到响应'}`, 'error');
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : '请求异常';
    setHint(testResult, `连接失败：${msg}`, 'error');
  } finally {
    testButton.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void handleSave();
});

async function handleSave(): Promise<void> {
  const draft = readFormConfig();
  if (draft.engine === 'openai') {
    if (!draft.openai.baseUrl) {
      setHint(saveStatus, '启用 OpenAI 兼容 API 时 Base URL 不能为空', 'error');
      return;
    }
    if (!draft.openai.model) {
      setHint(saveStatus, '启用 OpenAI 兼容 API 时 Model 不能为空', 'error');
      return;
    }
  }

  saveButton.disabled = true;
  try {
    const saved = await saveConfig(draft);
    blacklistInput.value = formatBlacklistText(saved.blacklist);
    promptInput.value = saved.openai.systemPrompt;

    setHint(saveStatus, '已保存配置', 'success');
    if (saveToastTimer !== null) {
      clearTimeout(saveToastTimer);
    }
    saveToastTimer = setTimeout(() => {
      saveToastTimer = null;
      setHint(saveStatus, '');
    }, 2500);
  } catch (error) {
    const msg = error instanceof Error ? error.message : '保存失败';
    setHint(saveStatus, msg, 'error');
  } finally {
    saveButton.disabled = false;
  }
}

void initOptions();

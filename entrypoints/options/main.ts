import {
  createBlankOpenAIProfile,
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
  type OpenAIProfile,
  type OptionsToBackgroundMessage,
  type TargetLang,
  type TestConnectionResponse,
} from '../../core/messaging';

const form = document.getElementById('options-form') as HTMLFormElement;
const engineSelect = document.getElementById('engine') as HTMLSelectElement;
const openaiFields = document.getElementById('openai-fields') as HTMLDivElement;
const profileSelect = document.getElementById('profile-select') as HTMLSelectElement;
const addProfileButton = document.getElementById('add-profile-btn') as HTMLButtonElement;
const deleteProfileButton = document.getElementById('delete-profile-btn') as HTMLButtonElement;
const profileNameInput = document.getElementById('openai-profile-name') as HTMLInputElement;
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

let profiles: OpenAIProfile[] = [];
let activeProfileId = '';
let saveToastTimer: ReturnType<typeof setTimeout> | null = null;

function setHint(
  el: HTMLElement,
  message: string,
  tone: 'neutral' | 'success' | 'error' = 'neutral'
): void {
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

function getCurrentProfile(): OpenAIProfile | undefined {
  return profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0];
}

function syncInputsToCurrentProfile(): void {
  const current = getCurrentProfile();
  if (!current) {
    return;
  }

  current.name = profileNameInput.value;
  current.baseUrl = baseUrlInput.value;
  current.apiKey = apiKeyInput.value;
  current.model = modelInput.value;
  current.systemPrompt = promptInput.value;

  const selectedOption = Array.from(profileSelect.options).find(
    (option) => option.value === current.id
  );
  if (selectedOption) {
    selectedOption.textContent = current.name.trim() || '未命名配置';
  }
}

function renderProfileControls(): void {
  const current = getCurrentProfile();
  if (!current) {
    return;
  }
  activeProfileId = current.id;

  profileSelect.textContent = '';
  for (const profile of profiles) {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = profile.name.trim() || '未命名配置';
    profileSelect.appendChild(option);
  }
  profileSelect.value = activeProfileId;

  profileNameInput.value = current.name;
  baseUrlInput.value = current.baseUrl;
  apiKeyInput.value = current.apiKey;
  modelInput.value = current.model;
  promptInput.value = current.systemPrompt;

  deleteProfileButton.disabled = profiles.length <= 1;
}

function readCurrentOpenAIInputs(): OpenAIConfig {
  return {
    baseUrl: baseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    model: modelInput.value.trim(),
    systemPrompt: promptInput.value.trim() || DEFAULT_SYSTEM_PROMPT,
  };
}

function readFormConfig(): ExtensionConfig {
  syncInputsToCurrentProfile();

  const engine = isEngineId(engineSelect.value) ? engineSelect.value : DEFAULT_CONFIG.engine;
  const targetLang: TargetLang = isTargetLang(targetLangSelect.value)
    ? targetLangSelect.value
    : DEFAULT_TARGET_LANG;
  const translationStyle = isTranslationStyle(styleSelect.value)
    ? styleSelect.value
    : DEFAULT_CONFIG.translationStyle;

  const preparedProfiles: OpenAIProfile[] = profiles.map((profile, idx) => ({
    id: profile.id,
    name: profile.name.trim() || `配置 ${idx + 1}`,
    baseUrl: profile.baseUrl.trim(),
    apiKey: profile.apiKey.trim(),
    model: profile.model.trim(),
    systemPrompt: profile.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
  }));

  return {
    engine,
    openaiProfiles: preparedProfiles,
    activeProfileId,
    targetLang,
    translationStyle,
    blacklist: parseBlacklistText(blacklistInput.value),
  };
}

async function initOptions(): Promise<void> {
  const config = await loadConfig();

  engineSelect.value = config.engine;
  profiles = config.openaiProfiles.map((profile) => ({ ...profile }));
  activeProfileId = config.activeProfileId;
  targetLangSelect.value = config.targetLang;
  styleSelect.value = config.translationStyle;
  blacklistInput.value = formatBlacklistText(config.blacklist);

  renderProfileControls();
  toggleOpenAISection();
}

engineSelect.addEventListener('change', () => {
  toggleOpenAISection();
  setHint(testResult, '');
});

for (const inputEl of [profileNameInput, baseUrlInput, apiKeyInput, modelInput, promptInput]) {
  inputEl.addEventListener('input', () => {
    syncInputsToCurrentProfile();
  });
}

profileSelect.addEventListener('change', () => {
  syncInputsToCurrentProfile();
  activeProfileId = profileSelect.value;
  renderProfileControls();
  setHint(testResult, '');
});

addProfileButton.addEventListener('click', () => {
  syncInputsToCurrentProfile();
  const nextProfile = createBlankOpenAIProfile(profiles);
  profiles.push(nextProfile);
  activeProfileId = nextProfile.id;
  renderProfileControls();
  setHint(testResult, '');
  profileNameInput.focus();
});

deleteProfileButton.addEventListener('click', () => {
  if (profiles.length <= 1) {
    return;
  }
  profiles = profiles.filter((profile) => profile.id !== activeProfileId);
  activeProfileId = profiles[0]?.id ?? '';
  renderProfileControls();
  setHint(testResult, '');
});

testButton.addEventListener('click', () => {
  void handleTestConnection();
});

async function handleTestConnection(): Promise<void> {
  const openai = readCurrentOpenAIInputs();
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
    const active = draft.openaiProfiles.find((p) => p.id === draft.activeProfileId);
    if (!active?.baseUrl) {
      setHint(saveStatus, '启用 OpenAI 兼容 API 时当前方案的 Base URL 不能为空', 'error');
      return;
    }
    if (!active?.model) {
      setHint(saveStatus, '启用 OpenAI 兼容 API 时当前方案的 Model 不能为空', 'error');
      return;
    }
  }

  saveButton.disabled = true;
  try {
    const saved = await saveConfig(draft);
    profiles = saved.openaiProfiles.map((profile) => ({ ...profile }));
    activeProfileId = saved.activeProfileId;
    blacklistInput.value = formatBlacklistText(saved.blacklist);
    renderProfileControls();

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

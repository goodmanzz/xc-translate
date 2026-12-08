import {
  DEFAULT_TARGET_LANG,
  isTargetLang,
  type PopupToContentMessage,
  type RestorePageResponse,
  type TargetLang,
  type TranslatePageResponse,
  type TranslationStatusResponse,
} from '../../core/messaging';

const LANG_STORAGE_KEY = 'xc_translate_target_lang';

type ButtonMode = 'translate' | 'restore';

const targetLangSelect = document.getElementById('target-lang') as HTMLSelectElement;
const actionButton = document.getElementById('action-btn') as HTMLButtonElement;
const statusText = document.getElementById('status-text') as HTMLParagraphElement;

let currentMode: ButtonMode = 'translate';
let activeTabId: number | null = null;

function loadTargetLang(): TargetLang {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && isTargetLang(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors.
  }
  return DEFAULT_TARGET_LANG;
}

function saveTargetLang(lang: TargetLang): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access errors.
  }
}

function setStatus(message: string, isError = false): void {
  statusText.textContent = message;
  statusText.classList.toggle('is-error', isError);
}

function renderButton(mode: ButtonMode, busy = false): void {
  currentMode = mode;
  actionButton.classList.toggle('is-restore', mode === 'restore');

  if (busy) {
    actionButton.disabled = true;
    actionButton.textContent = mode === 'restore' ? '正在还原...' : '启动中...';
    return;
  }

  actionButton.disabled = false;
  actionButton.textContent = mode === 'restore' ? '还原当前页' : '翻译当前页';
}

async function sendToActiveTab<T>(message: PopupToContentMessage): Promise<T> {
  if (activeTabId === null) {
    throw new Error('No active tab');
  }
  return (await browser.tabs.sendMessage(activeTabId, message)) as T;
}

async function initPopup(): Promise<void> {
  const initialLang = loadTargetLang();
  targetLangSelect.value = initialLang;

  targetLangSelect.addEventListener('change', () => {
    const nextLang = targetLangSelect.value;
    if (isTargetLang(nextLang)) {
      saveTargetLang(nextLang);
    }
  });

  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (typeof tab?.id !== 'number') {
      actionButton.disabled = true;
      setStatus('未找到当前标签页', true);
      return;
    }

    activeTabId = tab.id;
    const status = await sendToActiveTab<TranslationStatusResponse>({
      type: 'GET_TRANSLATION_STATUS',
    });

    if (status?.isTranslated || status?.isTranslating) {
      renderButton('restore');
      if (status.isTranslating) {
        setStatus('正文双语翻译已开启，滚动自动续翻');
      }
    } else {
      renderButton('translate');
    }
  } catch {
    actionButton.disabled = true;
    setStatus('当前页面不可翻译，或请刷新网页后重试', true);
  }
}

actionButton.addEventListener('click', () => {
  void handleActionClick();
});

async function handleActionClick(): Promise<void> {
  if (activeTabId === null) {
    return;
  }

  if (currentMode === 'restore') {
    renderButton('restore', true);
    setStatus('');
    try {
      await sendToActiveTab<RestorePageResponse>({ type: 'RESTORE_PAGE' });
      renderButton('translate');
    } catch {
      renderButton('restore');
      setStatus('还原失败，请刷新页面后重试', true);
    }
    return;
  }

  const selected = targetLangSelect.value;
  const targetLang: TargetLang = isTargetLang(selected) ? selected : DEFAULT_TARGET_LANG;

  renderButton('translate', true);
  setStatus('');

  try {
    const result = await sendToActiveTab<TranslatePageResponse>({
      type: 'TRANSLATE_PAGE',
      targetLang,
    });

    if (!result.ok) {
      renderButton('translate');
      setStatus(result.error || '翻译失败，请稍后重试', true);
      return;
    }

    if (result.totalBlocks > 0) {
      renderButton('restore');
      setStatus('已开启正文翻译，滚动页面自动续翻');
    } else {
      renderButton('translate');
      setStatus('未检测到可翻译的正文段落');
    }
  } catch {
    renderButton('translate');
    setStatus('无法连接页面，请刷新网页后重试', true);
  }
}

void initPopup();

import {
  findDirectTranslationChild,
  hasDirectTranslationChild,
  TRANS_ATTR,
  TRANS_ATTR_VALUE,
} from './extractor';

const LOADING_ATTR = 'data-pure-trans-loading';
const TRANS_SELECTOR = `[${TRANS_ATTR}="${TRANS_ATTR_VALUE}"]`;

function applyFinalStyles(node: HTMLElement): void {
  node.style.display = 'block';
  node.style.marginTop = '0.35em';
  node.style.width = '';
  node.style.minWidth = '';
  node.style.maxWidth = '';
  node.style.height = '';
  node.style.borderRadius = '';
  node.style.backgroundColor = '';
  node.style.color = 'inherit';
  node.style.opacity = '0.75';
  node.style.fontSize = '0.94em';
  node.style.lineHeight = '1.55';
}

function stopElementAnimations(node: Element): void {
  const animatable = node as Element & { getAnimations?: () => Array<{ cancel: () => void }> };
  if (typeof animatable.getAnimations === 'function') {
    for (const animation of animatable.getAnimations()) {
      animation.cancel();
    }
  }
}

/**
 * Show a subtle breathing loading placeholder in the translation slot.
 */
export function showTranslationPlaceholder(target: Element): void {
  if (!target.isConnected || hasDirectTranslationChild(target)) {
    return;
  }

  const placeholder = document.createElement('span');
  placeholder.setAttribute(TRANS_ATTR, TRANS_ATTR_VALUE);
  placeholder.setAttribute(LOADING_ATTR, '1');
  placeholder.setAttribute('aria-hidden', 'true');

  placeholder.style.display = 'block';
  placeholder.style.marginTop = '0.4em';
  placeholder.style.width = '44%';
  placeholder.style.minWidth = '72px';
  placeholder.style.maxWidth = '240px';
  placeholder.style.height = '0.85em';
  placeholder.style.borderRadius = '4px';
  placeholder.style.backgroundColor = 'currentColor';
  placeholder.style.opacity = '0.16';

  if (typeof placeholder.animate === 'function') {
    placeholder.animate(
      [{ opacity: 0.1 }, { opacity: 0.24 }, { opacity: 0.1 }],
      { duration: 1400, iterations: Infinity, easing: 'ease-in-out' }
    );
  }

  target.appendChild(placeholder);
}

/**
 * Seamlessly replace an existing placeholder (or append a new block node) with the translated text.
 */
export function applyTranslationResult(target: Element, translatedText: string): void {
  const cleanText = translatedText.trim();
  if (!cleanText || !target.isConnected) {
    removeTranslationPlaceholder(target);
    return;
  }

  const existing = findDirectTranslationChild(target);
  if (existing) {
    if (existing.getAttribute(LOADING_ATTR) !== '1') {
      return;
    }

    stopElementAnimations(existing);
    existing.removeAttribute(LOADING_ATTR);
    existing.removeAttribute('aria-hidden');
    if ('style' in existing) {
      applyFinalStyles(existing as HTMLElement);
    }
    existing.textContent = cleanText;
    return;
  }

  const transNode = document.createElement('span');
  transNode.setAttribute(TRANS_ATTR, TRANS_ATTR_VALUE);
  transNode.textContent = cleanText;
  applyFinalStyles(transNode);
  target.appendChild(transNode);
}

export function removeTranslationPlaceholder(target: Element): void {
  const existing = findDirectTranslationChild(target);
  if (existing && existing.getAttribute(LOADING_ATTR) === '1') {
    stopElementAnimations(existing);
    existing.remove();
  }
}

/**
 * Backward-compatible alias for inserting a completed translation node.
 */
export function appendTranslationNode(target: Element, translatedText: string): void {
  applyTranslationResult(target, translatedText);
}

/**
 * Remove all injected translation nodes and loading placeholders without mutating original DOM.
 */
export function restoreTranslations(root: ParentNode = document): number {
  const nodes = root.querySelectorAll(TRANS_SELECTOR);
  nodes.forEach((node) => {
    stopElementAnimations(node);
    node.remove();
  });
  return nodes.length;
}

export function hasTranslatedNodes(root: ParentNode = document): boolean {
  return root.querySelector(TRANS_SELECTOR) !== null;
}

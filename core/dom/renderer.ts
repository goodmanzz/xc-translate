import type { TranslationStyle } from '../messaging';
import {
  findDirectTranslationChild,
  hasDirectTranslationChild,
  TRANS_ATTR,
  TRANS_ATTR_VALUE,
} from './extractor';

const LOADING_ATTR = 'data-pure-trans-loading';
const TRANS_SELECTOR = `[${TRANS_ATTR}="${TRANS_ATTR_VALUE}"]`;
const BASE_CLASS = 'xc-trans-node';
const LOADING_CLASS = 'xc-trans-loading';

const STYLE_CLASS_MAP: Record<TranslationStyle, string> = {
  subtle: 'xc-trans-style-subtle',
  underline: 'xc-trans-style-underline',
  'left-border': 'xc-trans-style-left-border',
};

const ALL_STYLE_CLASSES = Object.values(STYLE_CLASS_MAP);

function applyStyleClass(node: Element, style: TranslationStyle): void {
  node.classList.add(BASE_CLASS);
  node.classList.remove(LOADING_CLASS, ...ALL_STYLE_CLASSES);
  node.classList.add(STYLE_CLASS_MAP[style]);
}

/**
 * Show a subtle breathing loading placeholder controlled via CSS classes.
 */
export function showTranslationPlaceholder(target: Element): void {
  if (!target.isConnected || hasDirectTranslationChild(target)) {
    return;
  }

  const placeholder = document.createElement('span');
  placeholder.setAttribute(TRANS_ATTR, TRANS_ATTR_VALUE);
  placeholder.setAttribute(LOADING_ATTR, '1');
  placeholder.setAttribute('aria-hidden', 'true');
  placeholder.classList.add(BASE_CLASS, LOADING_CLASS);
  target.appendChild(placeholder);
}

/**
 * Seamlessly replace an existing placeholder (or append a new block node) with the translated text.
 */
export function applyTranslationResult(
  target: Element,
  translatedText: string,
  style: TranslationStyle = 'subtle'
): void {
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

    existing.removeAttribute(LOADING_ATTR);
    existing.removeAttribute('aria-hidden');
    applyStyleClass(existing, style);
    existing.textContent = cleanText;
    return;
  }

  const transNode = document.createElement('span');
  transNode.setAttribute(TRANS_ATTR, TRANS_ATTR_VALUE);
  applyStyleClass(transNode, style);
  transNode.textContent = cleanText;
  target.appendChild(transNode);
}

export function removeTranslationPlaceholder(target: Element): void {
  const existing = findDirectTranslationChild(target);
  if (existing && existing.getAttribute(LOADING_ATTR) === '1') {
    existing.remove();
  }
}

export function updateTranslationStyles(
  style: TranslationStyle,
  root: ParentNode = document
): void {
  const nodes = root.querySelectorAll(TRANS_SELECTOR);
  nodes.forEach((node) => {
    if (node.getAttribute(LOADING_ATTR) !== '1') {
      applyStyleClass(node, style);
    }
  });
}

/**
 * Backward-compatible alias for inserting a completed translation node.
 */
export function appendTranslationNode(
  target: Element,
  translatedText: string,
  style: TranslationStyle = 'subtle'
): void {
  applyTranslationResult(target, translatedText, style);
}

/**
 * Remove all injected translation nodes and loading placeholders without mutating original DOM.
 */
export function restoreTranslations(root: ParentNode = document): number {
  const nodes = root.querySelectorAll(TRANS_SELECTOR);
  nodes.forEach((node) => node.remove());
  return nodes.length;
}

export function hasTranslatedNodes(root: ParentNode = document): boolean {
  return root.querySelector(TRANS_SELECTOR) !== null;
}

import { hasDirectTranslationChild, TRANS_ATTR, TRANS_ATTR_VALUE } from './extractor';

const TRANS_SELECTOR = `[${TRANS_ATTR}="${TRANS_ATTR_VALUE}"]`;

/**
 * Non-destructively append a block-level translation node at the end of `target`.
 */
export function appendTranslationNode(target: Element, translatedText: string): void {
  const cleanText = translatedText.trim();
  if (!cleanText || !target.isConnected) {
    return;
  }

  if (hasDirectTranslationChild(target)) {
    return;
  }

  const transNode = document.createElement('span');
  transNode.setAttribute(TRANS_ATTR, TRANS_ATTR_VALUE);
  transNode.textContent = cleanText;

  // Inherit color with reduced opacity so it stays readable on both light and dark pages.
  transNode.style.display = 'block';
  transNode.style.marginTop = '0.35em';
  transNode.style.color = 'inherit';
  transNode.style.opacity = '0.75';
  transNode.style.fontSize = '0.94em';
  transNode.style.lineHeight = '1.55';

  target.appendChild(transNode);
}

/**
 * Remove all injected translation nodes without mutating original DOM nodes.
 */
export function restoreTranslations(root: ParentNode = document): number {
  const nodes = root.querySelectorAll(TRANS_SELECTOR);
  nodes.forEach((node) => node.remove());
  return nodes.length;
}

export function hasTranslatedNodes(root: ParentNode = document): boolean {
  return root.querySelector(TRANS_SELECTOR) !== null;
}

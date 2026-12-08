export const TRANS_ATTR = 'data-pure-trans';
export const TRANS_ATTR_VALUE = '1';

const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'TD',
  'TH',
  'SUMMARY',
  'DT',
  'DD',
  'FIGCAPTION',
]);
const BLOCK_SELECTOR =
  'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, summary, dt, dd, figcaption';

const SKIP_TAGS = new Set([
  'NAV',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'TEXTAREA',
  'INPUT',
  'BUTTON',
  'SELECT',
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'MATH',
  'MJX-CONTAINER',
]);

const SKIP_ROLES = new Set([
  'navigation',
  'banner',
  'contentinfo',
  'complementary',
  'menubar',
  'menu',
  'search',
]);

const SKIP_EXACT_CLASSES = new Set([
  'katex',
  'MathJax',
  'katex-display',
  'MathJax_Display',
  'notranslate',
]);

const INLINE_NON_PROSE_TAGS = new Set([
  'CODE',
  'KBD',
  'SAMP',
  'SVG',
  'MATH',
  'MJX-CONTAINER',
]);

const ALWAYS_SKIP_TEXT_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'PRE',
  'SVG',
  'TEXTAREA',
  'INPUT',
  'BUTTON',
  'SELECT',
  'ANNOTATION',
  'ANNOTATION-XML',
]);

const CHROME_ID_RE =
  /^(?:site-?header|site-?footer|page-?header|page-?footer|header|footer|nav|navbar|nav-?bar|topbar|sidebar|side-?bar|breadcrumb|menu)$/i;
const CHROME_CLASS_RE =
  /^(?:site-?header|site-?footer|page-?footer|navbar|nav-?bar|topbar|top-?nav|bottom-?nav|sidebar|side-?bar|breadcrumb|breadcrumbs|header-?nav|footer-?nav)$/i;
const PURE_NUMERIC_OR_SYMBOL_RE = /^[\d\s.,:%+\-*/=()[\]{}#°]+$/;

export interface TranslatableBlock {
  element: Element;
  text: string;
}

/**
 * Scan main body content blocks while excluding nav/header/footer/sidebar,
 * code/interactive controls, math/SVG, untranslatable markers, and empty/numeric nodes.
 */
export function extractTranslatableBlocks(root: ParentNode = document): TranslatableBlock[] {
  const contentRoots = resolveMainContentRoots(root);
  const seen = new Set<Element>();
  const blocks: TranslatableBlock[] = [];

  for (const contentRoot of contentRoots) {
    const candidates = contentRoot.querySelectorAll(BLOCK_SELECTOR);

    for (const element of candidates) {
      if (seen.has(element)) {
        continue;
      }
      seen.add(element);

      if (!isEligibleElement(element)) {
        continue;
      }

      const proseOnlyText = collectText(element, true);
      if (isEmptyOrNumeric(proseOnlyText)) {
        continue;
      }

      const fullText = collectText(element, false);
      if (isEmptyOrNumeric(fullText)) {
        continue;
      }

      blocks.push({ element, text: fullText });
    }
  }

  return blocks;
}

export function findDirectTranslationChild(element: Element): Element | null {
  for (const child of element.children) {
    if (child.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
      return child;
    }
  }
  return null;
}

export function hasDirectTranslationChild(element: Element): boolean {
  return findDirectTranslationChild(element) !== null;
}

function resolveMainContentRoots(root: ParentNode): ParentNode[] {
  const mainRoots = pickTopLevelRoots(root, '[role="main"], main');
  if (mainRoots.length > 0 && hasExtractableCandidate(mainRoots)) {
    return mainRoots;
  }

  const articleRoots = pickTopLevelRoots(root, 'article');
  if (articleRoots.length > 0 && hasExtractableCandidate(articleRoots)) {
    return articleRoots;
  }

  return [root];
}

function pickTopLevelRoots(root: ParentNode, selector: string): Element[] {
  const matched = Array.from(root.querySelectorAll(selector));
  const selected: Element[] = [];

  for (const el of matched) {
    if (hasExcludedAncestor(el)) {
      continue;
    }
    if (selected.some((parent) => parent.contains(el))) {
      continue;
    }
    selected.push(el);
  }

  return selected;
}

function hasExtractableCandidate(roots: Element[]): boolean {
  for (const root of roots) {
    const candidates = root.querySelectorAll(BLOCK_SELECTOR);
    for (const candidate of candidates) {
      if (isEligibleElement(candidate) && !isEmptyOrNumeric(collectText(candidate, true))) {
        return true;
      }
    }
  }
  return false;
}

function isEligibleElement(element: Element): boolean {
  if (hasExcludedAncestor(element)) {
    return false;
  }

  if (hasDirectTranslationChild(element)) {
    return false;
  }

  return true;
}

function getElementClasses(element: Element): string[] {
  if (element.classList && element.classList.length > 0) {
    return Array.from(element.classList);
  }
  if (typeof element.className === 'string' && element.className.trim()) {
    return element.className.trim().split(/\s+/);
  }
  return [];
}

function hasSkipMarkerClassOrAttr(element: Element): boolean {
  if (element.getAttribute('translate')?.toLowerCase() === 'no') {
    return true;
  }

  const contentEditable = element.getAttribute('contenteditable')?.toLowerCase();
  if (contentEditable === 'true' || contentEditable === '') {
    return true;
  }

  const classes = getElementClasses(element);
  return classes.some((cls) => SKIP_EXACT_CLASSES.has(cls));
}

function hasExcludedAncestor(element: Element): boolean {
  let current: Element | null = element;

  while (current) {
    const tag = current.tagName.toUpperCase();

    if (SKIP_TAGS.has(tag)) {
      return true;
    }

    if (current.hasAttribute('hidden') || current.getAttribute('aria-hidden') === 'true') {
      return true;
    }

    if (current.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
      return true;
    }

    if (hasSkipMarkerClassOrAttr(current)) {
      return true;
    }

    const role = current.getAttribute('role')?.toLowerCase();
    if (role && SKIP_ROLES.has(role)) {
      return true;
    }

    if (tag !== 'MAIN' && tag !== 'ARTICLE' && tag !== 'BODY' && tag !== 'HTML') {
      if (current.id && CHROME_ID_RE.test(current.id)) {
        return true;
      }

      const classes = getElementClasses(current);
      if (classes.some((cls) => CHROME_CLASS_RE.test(cls))) {
        return true;
      }
    }

    current = current.parentElement;
  }

  return false;
}

/**
 * Collect text belonging to `element` while skipping nested target blocks, hidden
 * elements, SVGs, and optionally inline code/math/untranslatable fragments.
 */
function collectText(root: Element, excludeInlineNonProse: boolean): string {
  const chunks: string[] = [];

  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue) {
        chunks.push(node.nodeValue);
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return;
    }

    const el = node as Element;
    const tag = el.tagName.toUpperCase();

    if (el !== root && BLOCK_TAGS.has(tag)) {
      return;
    }

    if (el.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
      return;
    }

    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
      return;
    }

    if (ALWAYS_SKIP_TEXT_TAGS.has(tag)) {
      return;
    }

    if (tag === 'BR') {
      chunks.push(' ');
      return;
    }

    if (
      excludeInlineNonProse &&
      (INLINE_NON_PROSE_TAGS.has(tag) || hasSkipMarkerClassOrAttr(el))
    ) {
      return;
    }

    for (const child of el.childNodes) {
      walk(child);
    }
  }

  walk(root);
  return chunks.join('').replace(/\s+/g, ' ').trim();
}

function isEmptyOrNumeric(text: string): boolean {
  if (!text) {
    return true;
  }
  return PURE_NUMERIC_OR_SYMBOL_RE.test(text);
}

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
const SKIP_TAGS = new Set(['CODE', 'PRE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'NAV', 'ASIDE', 'FOOTER']);
const SKIP_ROLES = new Set([
  'navigation',
  'banner',
  'contentinfo',
  'complementary',
  'menubar',
  'menu',
  'search',
]);
const CHROME_ID_RE =
  /^(?:site-?header|site-?footer|page-?header|page-?footer|header|footer|nav|navbar|nav-?bar|topbar|sidebar|side-?bar|breadcrumb|menu)$/i;
const CHROME_CLASS_RE =
  /^(?:site-?header|site-?footer|page-?footer|navbar|nav-?bar|topbar|top-?nav|bottom-?nav|sidebar|side-?bar|breadcrumb|breadcrumbs|header-?nav|footer-?nav)$/i;
const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'PRE']);
const PURE_NUMERIC_OR_SYMBOL_RE = /^[\d\s.,:%+\-*/=()[\]{}#°]+$/;

export interface TranslatableBlock {
  element: Element;
  text: string;
}

/**
 * Scan main body content blocks while excluding top/bottom navbars, sidebars, footers,
 * code/script/style blocks, and pure whitespace/numeric nodes.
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
    if (hasChromeAncestor(el)) {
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

export function hasDirectTranslationChild(element: Element): boolean {
  for (const child of element.children) {
    if (child.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
      return true;
    }
  }
  return false;
}

function isEligibleElement(element: Element): boolean {
  if (hasChromeAncestor(element)) {
    return false;
  }

  if (hasDirectTranslationChild(element)) {
    return false;
  }

  return true;
}

function hasChromeAncestor(element: Element): boolean {
  let current: Element | null = element;

  while (current) {
    const tag = current.tagName;

    if (SKIP_TAGS.has(tag)) {
      return true;
    }

    if (tag === 'HEADER') {
      const insideMainOrArticle = current.closest('main, article') !== null;
      const containsNav = current.querySelector('nav, [role="navigation"], [role="search"]') !== null;
      if (!insideMainOrArticle || containsNav) {
        return true;
      }
    }

    if (current.hasAttribute('hidden') || current.getAttribute('aria-hidden') === 'true') {
      return true;
    }

    if (current.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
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

      if (typeof current.className === 'string' && current.className.trim()) {
        const classes = current.className.trim().split(/\s+/);
        if (classes.some((cls) => CHROME_CLASS_RE.test(cls))) {
          return true;
        }
      }
    }

    current = current.parentElement;
  }

  return false;
}

/**
 * Collect text belonging to `element` while skipping nested target blocks (to avoid
 * double translation such as `<blockquote><p>...</p></blockquote>`) and ignored tags.
 */
function collectText(root: Element, excludeInlineCode: boolean): string {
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
    if (el !== root && BLOCK_TAGS.has(el.tagName)) {
      return;
    }

    if (el.getAttribute(TRANS_ATTR) === TRANS_ATTR_VALUE) {
      return;
    }

    if (SKIP_TEXT_TAGS.has(el.tagName)) {
      return;
    }

    if (el.tagName === 'BR') {
      chunks.push(' ');
      return;
    }

    if (excludeInlineCode && el.tagName === 'CODE') {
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

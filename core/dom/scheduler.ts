import type { TranslatableBlock } from './extractor';

export interface ViewportTranslatorOptions {
  blocks: TranslatableBlock[];
  translate: (text: string) => Promise<string>;
  onTranslated: (block: TranslatableBlock, translatedText: string) => void;
  concurrency?: number;
  preloadMarginPx?: number;
}

/**
 * Translate visible blocks first with bounded concurrency, and lazily trigger
 * remaining blocks via IntersectionObserver as the user scrolls.
 */
export class ViewportTranslationScheduler {
  private readonly translate: (text: string) => Promise<string>;
  private readonly onTranslated: (block: TranslatableBlock, translatedText: string) => void;
  private readonly concurrency: number;
  private readonly preloadMarginPx: number;

  private readonly pendingByElement = new Map<Element, TranslatableBlock>();
  private readonly scheduledElements = new WeakSet<Element>();
  private readonly queue: TranslatableBlock[] = [];

  private observer: IntersectionObserver | null = null;
  private activeWorkers = 0;
  private disposed = false;

  constructor(options: ViewportTranslatorOptions) {
    this.translate = options.translate;
    this.onTranslated = options.onTranslated;
    this.concurrency = options.concurrency ?? 4;
    this.preloadMarginPx = options.preloadMarginPx ?? 250;

    for (const block of options.blocks) {
      this.pendingByElement.set(block.element, block);
    }
  }

  start(): void {
    if (this.disposed || this.pendingByElement.size === 0) {
      return;
    }

    // Immediately queue blocks already in or near the viewport before waiting for scroll/IO.
    this.enqueueNearViewportBlocks();

    if (this.pendingByElement.size > 0 && typeof IntersectionObserver === 'function') {
      this.observer = new IntersectionObserver(
        (entries) => {
          if (this.disposed) {
            return;
          }

          let added = false;
          for (const entry of entries) {
            if (!entry.isIntersecting) {
              continue;
            }
            const block = this.pendingByElement.get(entry.target);
            if (block && this.enqueueBlock(block)) {
              added = true;
            }
          }

          if (added) {
            this.pumpQueue();
          }
        },
        {
          root: null,
          rootMargin: `${this.preloadMarginPx}px 0px`,
          threshold: 0,
        }
      );

      for (const element of this.pendingByElement.keys()) {
        this.observer.observe(element);
      }
    }

    this.pumpQueue();
  }

  stop(): void {
    this.disposed = true;
    this.observer?.disconnect();
    this.observer = null;
    this.pendingByElement.clear();
    this.queue.length = 0;
  }

  isActive(): boolean {
    return !this.disposed;
  }

  private enqueueNearViewportBlocks(): void {
    if (typeof window === 'undefined') {
      // Fallback for non-window test environments: enqueue everything immediately.
      for (const block of Array.from(this.pendingByElement.values())) {
        this.enqueueBlock(block);
      }
      return;
    }

    const viewTop = -this.preloadMarginPx;
    const viewBottom = window.innerHeight + this.preloadMarginPx;

    for (const block of Array.from(this.pendingByElement.values())) {
      const rect = block.element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
      if (rect.bottom >= viewTop && rect.top <= viewBottom) {
        this.enqueueBlock(block);
      }
    }
  }

  private enqueueBlock(block: TranslatableBlock): boolean {
    if (this.disposed || this.scheduledElements.has(block.element)) {
      return false;
    }

    this.scheduledElements.add(block.element);
    this.pendingByElement.delete(block.element);
    this.observer?.unobserve(block.element);
    this.queue.push(block);
    return true;
  }

  private popNextBlock(): TranslatableBlock | undefined {
    if (this.queue.length <= 1 || typeof window === 'undefined') {
      return this.queue.shift();
    }

    // Prioritize blocks currently visible inside the viewport if user scrolled quickly.
    const viewHeight = window.innerHeight;
    const visibleIndex = this.queue.findIndex((item) => {
      const rect = item.element.getBoundingClientRect();
      return rect.bottom >= 0 && rect.top <= viewHeight;
    });

    if (visibleIndex > 0) {
      const [picked] = this.queue.splice(visibleIndex, 1);
      return picked;
    }

    return this.queue.shift();
  }

  private pumpQueue(): void {
    while (!this.disposed && this.activeWorkers < this.concurrency && this.queue.length > 0) {
      const next = this.popNextBlock();
      if (!next) {
        break;
      }

      this.activeWorkers += 1;
      void this.processBlock(next);
    }
  }

  private async processBlock(block: TranslatableBlock): Promise<void> {
    try {
      if (this.disposed || !block.element.isConnected) {
        return;
      }
      const translatedText = await this.translate(block.text);
      if (this.disposed || !block.element.isConnected) {
        return;
      }
      this.onTranslated(block, translatedText);
    } catch {
      // Skip failed segment so other visible paragraphs keep rendering smoothly.
    } finally {
      this.activeWorkers -= 1;
      this.pumpQueue();
    }
  }
}

import type { TranslateBatchItemResult } from '../messaging';
import type { TranslatableBlock } from './extractor';

export interface ViewportTranslatorOptions {
  blocks: TranslatableBlock[];
  translateBatch: (texts: string[]) => Promise<TranslateBatchItemResult[]>;
  onQueued?: (block: TranslatableBlock) => void;
  onTranslated: (block: TranslatableBlock, translatedText: string) => void;
  onFailed?: (block: TranslatableBlock) => void;
  preloadMarginPx?: number;
  batchDebounceMs?: number;
  maxBatchItems?: number;
  maxBatchChars?: number;
}

/**
 * Lazily observe blocks via IntersectionObserver (600px preload), debounce into
 * size-bounded batches, and ignore stale responses when stopped/restored via sessionId.
 */
export class ViewportTranslationScheduler {
  private readonly translateBatch: (texts: string[]) => Promise<TranslateBatchItemResult[]>;
  private readonly onQueued?: (block: TranslatableBlock) => void;
  private readonly onTranslated: (block: TranslatableBlock, translatedText: string) => void;
  private readonly onFailed?: (block: TranslatableBlock) => void;
  private readonly preloadMarginPx: number;
  private readonly batchDebounceMs: number;
  private readonly maxBatchItems: number;
  private readonly maxBatchChars: number;

  private readonly pendingByElement = new Map<Element, TranslatableBlock>();
  private readonly scheduledElements = new WeakSet<Element>();
  private readonly batchBuffer: TranslatableBlock[] = [];

  private observer: IntersectionObserver | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionId = 0;
  private disposed = false;

  constructor(options: ViewportTranslatorOptions) {
    this.translateBatch = options.translateBatch;
    this.onQueued = options.onQueued;
    this.onTranslated = options.onTranslated;
    this.onFailed = options.onFailed;
    this.preloadMarginPx = options.preloadMarginPx ?? 600;
    this.batchDebounceMs = options.batchDebounceMs ?? 100;
    this.maxBatchItems = options.maxBatchItems ?? 10;
    this.maxBatchChars = options.maxBatchChars ?? 1500;

    for (const block of options.blocks) {
      this.pendingByElement.set(block.element, block);
    }
  }

  start(): void {
    if (this.disposed || this.pendingByElement.size === 0) {
      return;
    }

    this.sessionId += 1;

    if (typeof IntersectionObserver === 'function') {
      this.observer = new IntersectionObserver(
        (entries) => {
          if (this.disposed) {
            return;
          }

          for (const entry of entries) {
            if (!entry.isIntersecting) {
              continue;
            }
            const block = this.pendingByElement.get(entry.target);
            if (block) {
              this.enqueueBlock(block);
            }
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

    // Also evaluate current viewport immediately so visible blocks do not wait for an IO tick.
    this.enqueueNearViewportBlocks();
  }

  stop(): void {
    this.disposed = true;
    this.sessionId += 1;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.observer?.disconnect();
    this.observer = null;
    this.pendingByElement.clear();
    this.batchBuffer.length = 0;
  }

  isActive(): boolean {
    return !this.disposed;
  }

  get currentSessionId(): number {
    return this.sessionId;
  }

  private enqueueNearViewportBlocks(): void {
    if (typeof window === 'undefined') {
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

  private enqueueBlock(block: TranslatableBlock): void {
    if (this.disposed || this.scheduledElements.has(block.element)) {
      return;
    }

    this.scheduledElements.add(block.element);
    this.pendingByElement.delete(block.element);
    this.observer?.unobserve(block.element);
    this.onQueued?.(block);

    const currentBufferChars = this.batchBuffer.reduce((sum, item) => sum + item.text.length, 0);
    const wouldExceedItems = this.batchBuffer.length >= this.maxBatchItems;
    const wouldExceedChars =
      this.batchBuffer.length > 0 && currentBufferChars + block.text.length > this.maxBatchChars;

    if (wouldExceedItems || wouldExceedChars) {
      this.flushBufferedBatch();
    }

    this.batchBuffer.push(block);

    const nextChars = this.batchBuffer.reduce((sum, item) => sum + item.text.length, 0);
    if (this.batchBuffer.length >= this.maxBatchItems || nextChars >= this.maxBatchChars) {
      this.flushBufferedBatch();
      return;
    }

    this.scheduleDebounceFlush();
  }

  private scheduleDebounceFlush(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.flushBufferedBatch();
    }, this.batchDebounceMs);
  }

  private flushBufferedBatch(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.disposed || this.batchBuffer.length === 0) {
      return;
    }

    const batch = this.batchBuffer.splice(0, this.batchBuffer.length);
    const activeSession = this.sessionId;
    void this.dispatchBatch(batch, activeSession);
  }

  private async dispatchBatch(batch: TranslatableBlock[], activeSession: number): Promise<void> {
    try {
      const results = await this.translateBatch(batch.map((item) => item.text));
      if (this.disposed || activeSession !== this.sessionId) {
        return;
      }

      for (const [index, block] of batch.entries()) {
        if (!block.element.isConnected) {
          continue;
        }

        const itemResult = results[index];
        if (itemResult?.ok) {
          this.onTranslated(block, itemResult.translatedText);
        } else {
          this.onFailed?.(block);
        }
      }
    } catch {
      if (this.disposed || activeSession !== this.sessionId) {
        return;
      }
      for (const block of batch) {
        if (block.element.isConnected) {
          this.onFailed?.(block);
        }
      }
    }
  }
}

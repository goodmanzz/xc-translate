import { TranslationCache } from '../cache';
import type { TargetLang, TranslateBatchItemResult } from '../messaging';
import { HttpStatusError, translateBatchRawWithGoogle, translateWithGoogle } from './google';
import { ConcurrencyQueue } from './queue';

export interface TranslationServiceOptions {
  cache?: TranslationCache;
  queue?: ConcurrencyQueue;
  translateSingleFn?: (text: string, targetLang: TargetLang) => Promise<string>;
  translateBatchRawFn?: (texts: string[], targetLang: TargetLang) => Promise<string[] | null>;
}

/**
 * Coordinate LRU caching, bounded concurrency queue (max 3), batch merging,
 * and safe single-item fallback on segment-count mismatches.
 */
export class TranslationService {
  private readonly cache: TranslationCache;
  private readonly queue: ConcurrencyQueue;
  private readonly translateSingleFn: (text: string, targetLang: TargetLang) => Promise<string>;
  private readonly translateBatchRawFn: (
    texts: string[],
    targetLang: TargetLang
  ) => Promise<string[] | null>;

  constructor(options: TranslationServiceOptions = {}) {
    this.cache = options.cache ?? new TranslationCache(2000);
    this.queue = options.queue ?? new ConcurrencyQueue(3);
    this.translateSingleFn = options.translateSingleFn ?? translateWithGoogle;
    this.translateBatchRawFn = options.translateBatchRawFn ?? translateBatchRawWithGoogle;
  }

  async translateSingle(text: string, targetLang: TargetLang): Promise<string> {
    const cached = this.cache.get(targetLang, text);
    if (cached !== undefined) {
      return cached;
    }

    const translated = await this.queue.enqueue(() => this.translateSingleFn(text, targetLang));
    this.cache.set(targetLang, text, translated);
    return translated;
  }

  async translateBatch(texts: string[], targetLang: TargetLang): Promise<TranslateBatchItemResult[]> {
    const results: Array<TranslateBatchItemResult | null> = new Array(texts.length).fill(null);
    const missingEntries: Array<{ index: number; text: string }> = [];

    for (const [index, text] of texts.entries()) {
      const cached = this.cache.get(targetLang, text);
      if (cached !== undefined) {
        results[index] = { ok: true, translatedText: cached };
      } else {
        missingEntries.push({ index, text });
      }
    }

    if (missingEntries.length === 0) {
      return results as TranslateBatchItemResult[];
    }

    const firstMissing = missingEntries[0];
    if (missingEntries.length === 1 && firstMissing) {
      results[firstMissing.index] = await this.translateSingleSafe(firstMissing.text, targetLang);
      return results as TranslateBatchItemResult[];
    }

    const missingTexts = missingEntries.map((entry) => entry.text);
    let merged: string[] | null = null;
    let batchError: unknown = null;
    try {
      merged = await this.queue.enqueue(() => this.translateBatchRawFn(missingTexts, targetLang));
    } catch (error) {
      batchError = error;
    }

    if (merged && merged.length === missingEntries.length) {
      for (const [offset, entry] of missingEntries.entries()) {
        const translated = merged[offset];
        if (translated === undefined) {
          continue;
        }
        this.cache.set(targetLang, entry.text, translated);
        results[entry.index] = { ok: true, translatedText: translated };
      }
      return results as TranslateBatchItemResult[];
    }

    // Only fall back to single-item calls on mismatch (merged === null) or URI-too-long (414).
    // If a batch already exhausted retries on 429 or network outage, fail its items cleanly without amplifying load.
    const shouldFallbackToSingle =
      batchError === null || (batchError instanceof HttpStatusError && batchError.status === 414);

    if (!shouldFallbackToSingle) {
      const errMsg = batchError instanceof Error ? batchError.message : 'Batch translation failed';
      for (const entry of missingEntries) {
        results[entry.index] = { ok: false, error: errMsg };
      }
      return results as TranslateBatchItemResult[];
    }

    // Fallback to independent per-item translation when batch segment counts mismatch.
    const fallbackResults = await Promise.all(
      missingEntries.map((entry) => this.translateSingleSafe(entry.text, targetLang))
    );

    for (const [offset, entry] of missingEntries.entries()) {
      results[entry.index] = fallbackResults[offset] ?? {
        ok: false,
        error: 'Translation request failed',
      };
    }

    return results as TranslateBatchItemResult[];
  }

  private async translateSingleSafe(
    text: string,
    targetLang: TargetLang
  ): Promise<TranslateBatchItemResult> {
    try {
      const translatedText = await this.translateSingle(text, targetLang);
      return { ok: true, translatedText };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Translation request failed';
      return { ok: false, error: message };
    }
  }
}

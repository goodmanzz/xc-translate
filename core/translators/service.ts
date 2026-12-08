import { TranslationCache } from '../cache';
import type { TargetLang, TranslateBatchItemResult } from '../messaging';
import { HttpStatusError, type Translator } from './base';
import { GoogleTranslator } from './google';
import { ConcurrencyQueue } from './queue';

export interface TranslationServiceOptions {
  cache?: TranslationCache;
  queue?: ConcurrencyQueue;
  defaultTranslator?: Translator;
}

/**
 * Coordinate engine-aware LRU caching, bounded concurrency queue (max 3),
 * batch merging, and safe single-item fallback on segment-count mismatches.
 */
export class TranslationService {
  private readonly cache: TranslationCache;
  private readonly queue: ConcurrencyQueue;
  private readonly defaultTranslator: Translator;

  constructor(options: TranslationServiceOptions = {}) {
    this.cache = options.cache ?? new TranslationCache(2000);
    this.queue = options.queue ?? new ConcurrencyQueue(3);
    this.defaultTranslator = options.defaultTranslator ?? new GoogleTranslator();
  }

  async translateSingle(
    text: string,
    targetLang: TargetLang,
    translator: Translator = this.defaultTranslator
  ): Promise<string> {
    const cached = this.cache.get(translator.id, translator.model, targetLang, text);
    if (cached !== undefined) {
      return cached;
    }

    const translated = await this.queue.enqueue(() =>
      translator.translateSingle(text, targetLang)
    );
    this.cache.set(translator.id, translator.model, targetLang, text, translated);
    return translated;
  }

  async translateBatch(
    texts: string[],
    targetLang: TargetLang,
    translator: Translator = this.defaultTranslator
  ): Promise<TranslateBatchItemResult[]> {
    const results: Array<TranslateBatchItemResult | null> = new Array(texts.length).fill(null);
    const missingEntries: Array<{ index: number; text: string }> = [];

    for (const [index, text] of texts.entries()) {
      const cached = this.cache.get(translator.id, translator.model, targetLang, text);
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
      results[firstMissing.index] = await this.translateSingleSafe(
        firstMissing.text,
        targetLang,
        translator
      );
      return results as TranslateBatchItemResult[];
    }

    const missingTexts = missingEntries.map((entry) => entry.text);
    let merged: string[] | null = null;
    let batchError: unknown = null;

    try {
      merged = await this.queue.enqueue(() =>
        translator.translateBatchRaw(missingTexts, targetLang)
      );
    } catch (error) {
      batchError = error;
    }

    if (merged && merged.length === missingEntries.length) {
      for (const [offset, entry] of missingEntries.entries()) {
        const translated = merged[offset];
        if (translated === undefined) {
          continue;
        }
        this.cache.set(translator.id, translator.model, targetLang, entry.text, translated);
        results[entry.index] = { ok: true, translatedText: translated };
      }
      return results as TranslateBatchItemResult[];
    }

    // Fall back to independent single-item requests on segment mismatch / invalid JSON
    // or URI-too-long (414); fail cleanly when batch already exhausted retries on 429/network.
    const shouldFallbackToSingle =
      batchError === null || (batchError instanceof HttpStatusError && batchError.status === 414);

    if (!shouldFallbackToSingle) {
      const errMsg = batchError instanceof Error ? batchError.message : 'Batch translation failed';
      for (const entry of missingEntries) {
        results[entry.index] = { ok: false, error: errMsg };
      }
      return results as TranslateBatchItemResult[];
    }

    const fallbackResults = await Promise.all(
      missingEntries.map((entry) => this.translateSingleSafe(entry.text, targetLang, translator))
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
    targetLang: TargetLang,
    translator: Translator
  ): Promise<TranslateBatchItemResult> {
    try {
      const translatedText = await this.translateSingle(text, targetLang, translator);
      return { ok: true, translatedText };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Translation request failed';
      return { ok: false, error: message };
    }
  }
}

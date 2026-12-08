import type { EngineId, TargetLang } from './messaging';

const DEFAULT_MAX_ENTRIES = 2000;

/**
 * In-memory LRU translation cache keyed by engine, model, target language, and source text.
 */
export class TranslationCache {
  private readonly maxEntries: number;
  private readonly store = new Map<string, string>();

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get size(): number {
    return this.store.size;
  }

  get(engine: EngineId, model: string, targetLang: TargetLang, text: string): string | undefined {
    const key = this.makeKey(engine, model, targetLang, text);
    const hit = this.store.get(key);
    if (hit === undefined) {
      return undefined;
    }

    // Refresh recency for true LRU eviction order.
    this.store.delete(key);
    this.store.set(key, hit);
    return hit;
  }

  set(
    engine: EngineId,
    model: string,
    targetLang: TargetLang,
    text: string,
    translatedText: string
  ): void {
    const key = this.makeKey(engine, model, targetLang, text);
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, translatedText);
  }

  clear(): void {
    this.store.clear();
  }

  private makeKey(engine: EngineId, model: string, targetLang: TargetLang, text: string): string {
    return `${engine}\u0000${model.trim()}\u0000${targetLang}\u0000${text.trim()}`;
  }
}

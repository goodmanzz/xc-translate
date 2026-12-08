import type { EngineId, TargetLang } from '../messaging';

export const DEFAULT_RETRY_DELAYS_MS = [1000, 2000] as const;

export interface RetryOptions {
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export interface Translator {
  readonly id: EngineId;
  readonly model: string;
  readonly cacheScope: string;
  translateSingle(text: string, targetLang: TargetLang): Promise<string>;
  translateBatchRaw(texts: string[], targetLang: TargetLang): Promise<string[] | null>;
}

export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

export class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

export class ResponseFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResponseFormatError';
  }
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableError(error: unknown): boolean {
  if (error instanceof RequestTimeoutError || error instanceof ResponseFormatError) {
    return false;
  }
  if (error instanceof HttpStatusError) {
    return error.status === 429 || error.status >= 500;
  }
  return true;
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  retryDelaysMs: readonly number[] = DEFAULT_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = defaultSleep
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const delay = retryDelaysMs[attempt];
      if (delay === undefined || !isRetryableError(error)) {
        break;
      }
      await sleep(delay);
    }
  }

  throw lastError;
}

/**
 * Run a fetch operation guarded by AbortController with explicit timeout reason
 * and normalized classification across timeout, HTTP status, format, and network errors.
 */
export async function withTimeoutSignal<T>(
  timeoutMs: number,
  timeoutMessage: string,
  task: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutError = new RequestTimeoutError(timeoutMessage);
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(timeoutError);
  }, timeoutMs);

  try {
    return await task(controller.signal);
  } catch (error) {
    if (
      error instanceof HttpStatusError ||
      error instanceof RequestTimeoutError ||
      error instanceof ResponseFormatError
    ) {
      throw error;
    }

    if (timedOut || controller.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error && reason.message) {
        throw new RequestTimeoutError(reason.message);
      }
      throw timeoutError;
    }

    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`网络无法连接：${detail}`);
  } finally {
    clearTimeout(timeoutId);
  }
}

export function getTargetLangLabel(targetLang: TargetLang): string {
  switch (targetLang) {
    case 'zh-CN':
      return 'Simplified Chinese (zh-CN)';
    case 'en':
      return 'English (en)';
    case 'ja':
      return 'Japanese (ja)';
  }
}

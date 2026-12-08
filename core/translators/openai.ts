import { DEFAULT_SYSTEM_PROMPT } from '../config';
import type { OpenAIConfig, OpenAIProfile, TargetLang } from '../messaging';
import {
  DEFAULT_RETRY_DELAYS_MS,
  defaultSleep,
  getTargetLangLabel,
  HttpStatusError,
  ResponseFormatError,
  withRetry,
  withTimeoutSignal,
  type RetryOptions,
  type Translator,
} from './base';

export const DEFAULT_OPENAI_TIMEOUT_MS = 60000;
export const OPENAI_TEST_TIMEOUT_MS = 20000;
const OPENAI_TEMPERATURE = 0.2;
const ERROR_BODY_SNIPPET_LEN = 200;

/**
 * Resolve an OpenAI-compatible Chat Completions endpoint URL regardless of
 * trailing slash or whether `/chat/completions` is already present.
 */
export function resolveChatCompletionsUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Base URL 不能为空');
  }

  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }

  return `${trimmed}/chat/completions`;
}

/**
 * Parse a JSON string array returned by an LLM, tolerating optional Markdown code fences.
 * Returns `null` when invalid or when the array length does not match `expectedLength`.
 */
export function parseOpenAIBatchArray(rawContent: string, expectedLength: number): string[] | null {
  let cleaned = rawContent.trim();
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch?.[1] !== undefined) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start === -1 || end <= start) {
      return null;
    }
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  if (!Array.isArray(parsed) || parsed.length !== expectedLength) {
    return null;
  }

  const results: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') {
      return null;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      return null;
    }
    results.push(trimmed);
  }

  return results;
}

function extractChatContent(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    return '';
  }
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return '';
  }

  const firstChoice = choices[0] as { message?: { content?: unknown } } | undefined;
  const content = firstChoice?.message?.content;

  if (typeof content === 'string') {
    return content.trim();
  }

  if (Array.isArray(content)) {
    const textParts: string[] = [];
    for (const part of content) {
      if (
        typeof part === 'object' &&
        part !== null &&
        typeof (part as { text?: unknown }).text === 'string'
      ) {
        textParts.push((part as { text: string }).text);
      }
    }
    return textParts.join('').trim();
  }

  return '';
}

async function extractErrorDetail(response: Response): Promise<string> {
  const statusLabel = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
  try {
    const raw = (await response.text()).trim();
    if (!raw) {
      return statusLabel;
    }
    const snippet = raw.slice(0, ERROR_BODY_SNIPPET_LEN);
    return `${statusLabel}: ${snippet}`;
  } catch {
    return statusLabel;
  }
}

export class OpenAITranslator implements Translator {
  readonly id = 'openai' as const;
  readonly model: string;
  readonly profileId: string;
  readonly cacheScope: string;
  private readonly config: OpenAIConfig;
  private readonly options: RetryOptions;

  constructor(config: OpenAIConfig | OpenAIProfile, options: RetryOptions = {}) {
    this.profileId = 'id' in config && typeof config.id === 'string' ? config.id.trim() : '';
    this.config = {
      baseUrl: config.baseUrl.trim(),
      apiKey: config.apiKey.trim(),
      model: config.model.trim(),
      systemPrompt: config.systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT,
    };
    this.model = this.config.model;
    const normalizedEndpoint = this.config.baseUrl.replace(/\/+$/, '');
    this.cacheScope = [
      'openai',
      this.profileId,
      normalizedEndpoint,
      this.model,
      this.config.systemPrompt,
    ].join('\u0000');
    this.options = options;
  }

  async translateSingle(text: string, targetLang: TargetLang): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) {
      return '';
    }

    const langLabel = getTargetLangLabel(targetLang);
    const userPrompt = `Translate the following text to ${langLabel}:\n\n${trimmed}`;

    return this.requestCompletion(this.config.systemPrompt, userPrompt);
  }

  async translateBatchRaw(texts: string[], targetLang: TargetLang): Promise<string[] | null> {
    if (texts.length === 0) {
      return [];
    }

    const first = texts[0];
    if (texts.length === 1 && first !== undefined) {
      return [await this.translateSingle(first, targetLang)];
    }

    const langLabel = getTargetLangLabel(targetLang);
    const systemPrompt = `${this.config.systemPrompt}\nWhen translating a JSON array, output ONLY a valid JSON array of translated strings with the exact same length (${texts.length}) and order.`;
    const userPrompt = `Translate each string in the following JSON array to ${langLabel}. Output ONLY a JSON array of strings:\n\n${JSON.stringify(texts)}`;

    const rawContent = await this.requestCompletion(systemPrompt, userPrompt);
    return parseOpenAIBatchArray(rawContent, texts.length);
  }

  private async requestCompletion(systemPrompt: string, userPrompt: string): Promise<string> {
    const endpoint = resolveChatCompletionsUrl(this.config.baseUrl);
    if (!this.config.model) {
      throw new Error('Model 不能为空');
    }

    const retryDelaysMs = this.options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    const sleep = this.options.sleep ?? defaultSleep;
    const timeoutMs = this.options.timeoutMs ?? DEFAULT_OPENAI_TIMEOUT_MS;
    const timeoutMessage = `请求超时（${Math.round(timeoutMs / 1000)}s），请检查网络、Base URL 或更换响应更快的非思考模型`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    }

    const requestBody = JSON.stringify({
      model: this.config.model,
      temperature: OPENAI_TEMPERATURE,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    });

    return withRetry(
      () =>
        withTimeoutSignal(timeoutMs, timeoutMessage, async (signal) => {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            signal,
            body: requestBody,
          });

          if (!response.ok) {
            const detail = await extractErrorDetail(response);
            throw new HttpStatusError(response.status, detail);
          }

          const rawText = await response.text();
          let payload: unknown;
          try {
            payload = JSON.parse(rawText);
          } catch {
            throw new ResponseFormatError(
              `接口返回的不是有效 JSON: ${rawText.trim().slice(0, ERROR_BODY_SNIPPET_LEN)}`
            );
          }

          const content = extractChatContent(payload);
          if (!content) {
            throw new ResponseFormatError('API 返回内容为空');
          }

          return content;
        }),
      retryDelaysMs,
      sleep
    );
  }
}

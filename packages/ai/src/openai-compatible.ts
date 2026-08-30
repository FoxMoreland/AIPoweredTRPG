import {
  parseStructuredResponse,
  topLevelFields,
  withSchemaInstruction,
} from './structured-output.js';
import {
  AiProviderError,
  redactProviderEndpoint,
  readProviderErrorBody,
  type AiRequest,
  type AiProviderErrorMetadata,
} from './types.js';
import type { AiCapabilities, AiProvider, AiStructuredResult, AiTextResult } from './types.js';
import type { z } from 'zod';

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  structuredGeneration?: boolean;
  structuredOutputMode?: 'auto' | 'native' | 'prompt';
  fetch?: typeof fetch;
}

interface ChatCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly id = 'openai-compatible';
  readonly capabilities: AiCapabilities;

  private readonly fetchImplementation: typeof fetch;

  constructor(private readonly config: OpenAiCompatibleConfig) {
    this.fetchImplementation = config.fetch ?? globalThis.fetch;
    this.capabilities = {
      textGeneration: true,
      structuredGeneration: config.structuredGeneration ?? true,
      streaming: false,
      toolCalls: false,
    };
  }

  async generateText(request: AiRequest): Promise<AiTextResult> {
    const response = await this.request(request, false);
    return this.toTextResult(response);
  }

  async generateStructured<T>(request: AiRequest, schema: z.ZodType<T>): Promise<T> {
    return (await this.generateStructuredResult(request, schema)).value;
  }

  async generateStructuredResult<T>(
    request: AiRequest,
    schema: z.ZodType<T>,
  ): Promise<AiStructuredResult<T>> {
    if (!this.capabilities.structuredGeneration) {
      throw new AiProviderError('invalid_response', '当前模型配置未启用结构化输出。');
    }
    const response = await this.request(withSchemaInstruction(request, schema), true);
    const textResult = this.toTextResult(response);
    const value = parseStructuredResponse(textResult.text, schema);
    return {
      value,
      model: textResult.model,
      finishReason: textResult.finishReason,
      ...(textResult.usage ? { usage: textResult.usage } : {}),
      returnedFields: topLevelFields(value),
    };
  }

  private async request(request: AiRequest, structured: boolean): Promise<ChatCompletionResponse> {
    const controller = new AbortController();
    const timeoutMs = Math.max(
      1,
      Math.min(this.config.timeoutMs, request.remainingTimeoutMs ?? Number.POSITIVE_INFINITY),
    );
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abortFromCaller = () => controller.abort();
    if (request.signal?.aborted) controller.abort();
    else request.signal?.addEventListener('abort', abortFromCaller, { once: true });
    const endpoint = `${this.config.baseUrl.replace(/\/+$/, '')}/chat/completions`;

    try {
      const response = await this.fetchImplementation(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: request.messages,
          stream: false,
          ...((request.temperature ?? this.config.defaultTemperature) === undefined
            ? {}
            : { temperature: request.temperature ?? this.config.defaultTemperature }),
          ...((request.maxTokens ?? this.config.defaultMaxTokens) === undefined
            ? {}
            : { max_tokens: request.maxTokens ?? this.config.defaultMaxTokens }),
          ...(structured &&
          (request.structuredOutputMode ?? this.config.structuredOutputMode ?? 'auto') !== 'prompt'
            ? { response_format: { type: 'json_object' } }
            : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw await this.fromHttpResponse(response, endpoint);
      }

      return (await response.json()) as ChatCompletionResponse;
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new AiProviderError('timeout', '模型请求超时。', {
          cause: error,
          provider: this.id,
          endpoint: redactProviderEndpoint(endpoint, this.config.apiKey),
          statusCode: 408,
        });
      }
      throw new AiProviderError('service_unavailable', '无法连接到模型服务。', {
        cause: error,
        provider: this.id,
        endpoint: redactProviderEndpoint(endpoint, this.config.apiKey),
      });
    } finally {
      clearTimeout(timeout);
      request.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  private toTextResult(response: ChatCompletionResponse): AiTextResult {
    const choice = response.choices?.[0];
    const text = choice?.message?.content;
    if (typeof text !== 'string') {
      throw new AiProviderError('invalid_response', '模型响应中缺少文本内容。');
    }

    return {
      text,
      model: response.model ?? this.config.model,
      finishReason: choice?.finish_reason ?? null,
      ...(response.usage
        ? {
            usage: {
              ...(response.usage.prompt_tokens === undefined
                ? {}
                : { promptTokens: response.usage.prompt_tokens }),
              ...(response.usage.completion_tokens === undefined
                ? {}
                : { completionTokens: response.usage.completion_tokens }),
            },
          }
        : {}),
    };
  }

  private async fromHttpResponse(response: Response, endpoint: string): Promise<AiProviderError> {
    const body = await readProviderErrorBody(response, this.config.apiKey);
    const detail = body.upstreamMessage ? `：${body.upstreamMessage}` : '';
    const requestId =
      body.requestId ?? response.headers.get('x-request-id') ?? response.headers.get('request-id');
    const metadata: AiProviderErrorMetadata = {
      provider: this.id,
      endpoint: redactProviderEndpoint(endpoint, this.config.apiKey),
      statusCode: response.status,
      ...body,
      ...(requestId ? { requestId } : {}),
      ...(response.headers.get('retry-after')
        ? { retryAfterMs: parseRetryAfter(response.headers.get('retry-after')) }
        : {}),
    };
    const status = response.status;
    if (status === 401 || status === 403) {
      return new AiProviderError('authentication', `模型服务拒绝了身份验证${detail}。`, metadata);
    }
    if (status === 429) {
      return new AiProviderError('rate_limit', `模型服务请求过于频繁${detail}。`, metadata);
    }
    if (status >= 500) {
      return new AiProviderError('service_unavailable', `模型服务暂时不可用${detail}。`, metadata);
    }
    return new AiProviderError(
      'invalid_response',
      `模型服务返回了 HTTP ${status}${detail}。`,
      metadata,
    );
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : undefined;
}

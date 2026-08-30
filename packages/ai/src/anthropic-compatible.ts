import { z } from 'zod';

import {
  parseStructuredResponse,
  topLevelFields,
  withSchemaInstruction,
} from './structured-output.js';
import {
  AiProviderError,
  redactProviderEndpoint,
  readProviderErrorBody,
  type AiProviderErrorMetadata,
} from './types.js';
import type {
  AiCapabilities,
  AiMessage,
  AiProvider,
  AiRequest,
  AiStructuredResult,
  AiTextResult,
} from './types.js';

export interface AnthropicCompatibleConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  anthropicVersion?: string;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  structuredGeneration?: boolean;
  structuredOutputMode?: 'auto' | 'native' | 'prompt';
  fetch?: typeof fetch;
}

interface AnthropicMessageResponse {
  model?: string;
  content?: Array<{ type?: string; text?: string }>;
  stop_reason?: string | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

interface AnthropicRequestBody {
  model: string;
  max_tokens: number;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  system?: string;
  temperature?: number;
  thinking?: {
    type: 'disabled';
  };
  output_config?: {
    format: {
      type: 'json_schema';
      schema: unknown;
    };
  };
}

const UNSUPPORTED_SCHEMA_KEYWORDS = new Set([
  '$schema',
  'default',
  'examples',
  'exclusiveMaximum',
  'exclusiveMinimum',
  'maxItems',
  'maxLength',
  'maximum',
  'minItems',
  'minLength',
  'minimum',
  'multipleOf',
  'uniqueItems',
]);

export class AnthropicCompatibleProvider implements AiProvider {
  readonly id = 'anthropic-compatible';
  readonly capabilities: AiCapabilities;

  private readonly fetchImplementation: typeof fetch;

  constructor(private readonly config: AnthropicCompatibleConfig) {
    this.fetchImplementation = config.fetch ?? globalThis.fetch;
    this.capabilities = {
      textGeneration: true,
      structuredGeneration: config.structuredGeneration ?? true,
      streaming: false,
      toolCalls: false,
    };
  }

  async generateText(request: AiRequest): Promise<AiTextResult> {
    return this.toTextResult(await this.request(request));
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
    const response = await this.request(withSchemaInstruction(request, schema), schema);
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

  private async request<T>(
    request: AiRequest,
    structuredSchema?: z.ZodType<T>,
  ): Promise<AnthropicMessageResponse> {
    const controller = new AbortController();
    const timeoutMs = Math.max(
      1,
      Math.min(this.config.timeoutMs, request.remainingTimeoutMs ?? Number.POSITIVE_INFINITY),
    );
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abortFromCaller = () => controller.abort();
    if (request.signal?.aborted) controller.abort();
    else request.signal?.addEventListener('abort', abortFromCaller, { once: true });
    const { system, messages } = splitAnthropicMessages(request.messages);
    if (messages.length === 0) {
      throw new AiProviderError('invalid_response', 'Claude请求必须包含至少一条用户或助手消息。');
    }
    const temperature = request.temperature ?? this.config.defaultTemperature;
    const sonnet5 = isClaudeSonnet5(this.config.model);
    const useNativeStructured =
      structuredSchema &&
      (request.structuredOutputMode ?? this.config.structuredOutputMode ?? 'auto') !== 'prompt';
    const endpoint = `${this.config.baseUrl.replace(/\/+$/, '')}/messages`;
    const diagnosticEndpoint = redactProviderEndpoint(endpoint, this.config.apiKey);
    const body: AnthropicRequestBody = {
      model: this.config.model,
      max_tokens: request.maxTokens ?? this.config.defaultMaxTokens ?? 4096,
      messages,
      ...(system ? { system } : {}),
      ...(temperature === undefined || sonnet5 ? {} : { temperature }),
      ...(sonnet5 ? { thinking: { type: 'disabled' as const } } : {}),
      ...(useNativeStructured
        ? {
            output_config: {
              format: {
                type: 'json_schema',
                schema: toAnthropicJsonSchema(z.toJSONSchema(structuredSchema)),
              },
            },
          }
        : {}),
    };

    try {
      const response = await this.fetchImplementation(endpoint, {
        method: 'POST',
        headers: {
          'anthropic-version': this.config.anthropicVersion ?? '2023-06-01',
          'content-type': 'application/json',
          'x-api-key': this.config.apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) throw await this.fromHttpResponse(response);
      return (await response.json()) as AnthropicMessageResponse;
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new AiProviderError('timeout', '模型请求超时。', {
          cause: error,
          provider: this.id,
          endpoint: diagnosticEndpoint,
          statusCode: 408,
        });
      }
      throw new AiProviderError('service_unavailable', '无法连接到模型服务。', {
        cause: error,
        provider: this.id,
        endpoint: diagnosticEndpoint,
      });
    } finally {
      clearTimeout(timeout);
      request.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  private toTextResult(response: AnthropicMessageResponse): AiTextResult {
    const text = (response.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n');
    if (!text) throw new AiProviderError('invalid_response', 'Claude响应中缺少文本内容。');
    return {
      text,
      model: response.model ?? this.config.model,
      finishReason: response.stop_reason ?? null,
      ...(response.usage
        ? {
            usage: {
              ...(response.usage.input_tokens === undefined
                ? {}
                : { promptTokens: response.usage.input_tokens }),
              ...(response.usage.output_tokens === undefined
                ? {}
                : { completionTokens: response.usage.output_tokens }),
            },
          }
        : {}),
    };
  }

  private async fromHttpResponse(response: Response): Promise<AiProviderError> {
    const status = response.status;
    const endpoint = `${this.config.baseUrl.replace(/\/+$/, '')}/messages`;
    const body = await readProviderErrorBody(response, this.config.apiKey);
    const upstreamMessage = body.upstreamMessage;
    const detail = upstreamMessage ? `：${upstreamMessage}` : '';
    const requestId =
      body.requestId ?? response.headers.get('x-request-id') ?? response.headers.get('request-id');
    const metadata: AiProviderErrorMetadata = {
      provider: this.id,
      endpoint: redactProviderEndpoint(endpoint, this.config.apiKey),
      statusCode: status,
      ...body,
      ...(requestId ? { requestId } : {}),
      ...(response.headers.get('retry-after')
        ? { retryAfterMs: parseRetryAfter(response.headers.get('retry-after')) }
        : {}),
    };
    if (status === 401 || status === 403) {
      return new AiProviderError('authentication', `模型服务拒绝了身份验证${detail}。`, metadata);
    }
    if (status === 408)
      return new AiProviderError('timeout', `模型服务请求超时${detail}。`, metadata);
    if (status === 429)
      return new AiProviderError('rate_limit', `模型服务请求过于频繁${detail}。`, metadata);
    if (status >= 500) {
      return new AiProviderError('service_unavailable', `模型服务暂时不可用${detail}。`, metadata);
    }
    return new AiProviderError(
      'invalid_response',
      `Claude兼容接口返回了 HTTP ${status}${detail}。`,
      metadata,
    );
  }
}

function isClaudeSonnet5(model: string): boolean {
  return /(?:^|[./:])claude-sonnet-5(?:$|[-:@])/iu.test(model.trim());
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : undefined;
}

function splitAnthropicMessages(messages: AiMessage[]): {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const conversation: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    const previous = conversation.at(-1);
    if (previous?.role === message.role)
      previous.content = `${previous.content}\n\n${message.content}`;
    else conversation.push({ role: message.role, content: message.content });
  }
  return { system, messages: conversation };
}

function toAnthropicJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toAnthropicJsonSchema);
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(source)) {
    if (!UNSUPPORTED_SCHEMA_KEYWORDS.has(key)) result[key] = toAnthropicJsonSchema(entry);
  }
  if (result.type === 'object') result.additionalProperties = false;
  return result;
}

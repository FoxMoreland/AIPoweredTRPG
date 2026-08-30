import type { z } from 'zod';

export type AiRole = 'system' | 'user' | 'assistant';

export interface AiMessage {
  role: AiRole;
  content: string;
}

export interface AiRequest {
  messages: AiMessage[];
  temperature?: number;
  maxTokens?: number;
  /**
   * Per-request deadline budget. Providers must clamp their configured
   * timeout to this value so transport retries cannot silently extend the
   * caller's total budget.
   */
  remainingTimeoutMs?: number;
  /** Optional caller-owned cancellation signal for workflow cancellation. */
  signal?: AbortSignal;
  /**
   * Structured output transport mode. `auto` keeps native output enabled
   * where supported; `prompt` deliberately omits provider-specific JSON
   * parameters for compatibility gateways.
   */
  structuredOutputMode?: 'auto' | 'native' | 'prompt';
}

export interface AiCapabilities {
  textGeneration: boolean;
  structuredGeneration: boolean;
  streaming: boolean;
  toolCalls: boolean;
}

export interface AiTextResult {
  text: string;
  model: string;
  finishReason: string | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export interface AiStructuredResult<T> {
  value: T;
  model: string;
  finishReason: string | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
  returnedFields: string[];
}

export interface AiProvider {
  readonly id: string;
  readonly capabilities: AiCapabilities;
  generateText(request: AiRequest): Promise<AiTextResult>;
  generateStructured<T>(request: AiRequest, schema: z.ZodType<T>): Promise<T>;
  generateStructuredResult<T>(
    request: AiRequest,
    schema: z.ZodType<T>,
  ): Promise<AiStructuredResult<T>>;
}

export type AiErrorCode =
  'timeout' | 'authentication' | 'rate_limit' | 'service_unavailable' | 'invalid_response';

export interface AiProviderErrorMetadata {
  provider?: string | undefined;
  endpoint?: string | undefined;
  statusCode?: number | undefined;
  upstreamType?: string | undefined;
  upstreamCode?: string | undefined;
  upstreamMessage?: string | undefined;
  requestId?: string | undefined;
  retryAfterMs?: number | undefined;
}

export type AiProviderErrorOptions = ErrorOptions & AiProviderErrorMetadata;

export class AiProviderError extends Error {
  readonly provider: string | undefined;
  readonly endpoint: string | undefined;
  readonly statusCode: number | undefined;
  readonly upstreamType: string | undefined;
  readonly upstreamCode: string | undefined;
  readonly upstreamMessage: string | undefined;
  readonly requestId: string | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(
    public readonly code: AiErrorCode,
    message: string,
    options?: AiProviderErrorOptions,
  ) {
    super(message, options);
    this.name = 'AiProviderError';
    this.provider = options?.provider;
    this.endpoint = options?.endpoint;
    this.statusCode = options?.statusCode;
    this.upstreamType = options?.upstreamType;
    this.upstreamCode = options?.upstreamCode;
    this.upstreamMessage = options?.upstreamMessage;
    this.requestId = options?.requestId;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface ParsedProviderErrorBody {
  upstreamType?: string;
  upstreamCode?: string;
  upstreamMessage?: string;
  requestId?: string;
  retryAfterMs?: number;
}

/**
 * Read a bounded provider error body without retaining secrets or an entire
 * upstream response. This intentionally accepts JSON, plain text and HTML
 * gateways because compatible proxies frequently do not preserve provider
 * error formats.
 */
export async function readProviderErrorBody(
  response: Response,
  apiKey: string,
): Promise<ParsedProviderErrorBody> {
  let raw = '';
  try {
    raw = (await response.text()).slice(0, 800);
  } catch {
    return {};
  }
  const safe = redactProviderText(raw, apiKey);
  try {
    const payload = JSON.parse(raw) as unknown;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return safe ? { upstreamMessage: safe } : {};
    }
    const root = payload as Record<string, unknown>;
    const nested =
      root.error && typeof root.error === 'object' && !Array.isArray(root.error)
        ? (root.error as Record<string, unknown>)
        : null;
    const stringError = typeof root.error === 'string' ? root.error : undefined;
    const message =
      (typeof nested?.message === 'string' ? nested.message : undefined) ??
      (typeof root.message === 'string' ? root.message : undefined) ??
      stringError;
    const requestId =
      (typeof root.request_id === 'string' ? root.request_id : undefined) ??
      (typeof root.requestId === 'string' ? root.requestId : undefined) ??
      (typeof nested?.request_id === 'string' ? nested.request_id : undefined) ??
      (typeof nested?.requestId === 'string' ? nested.requestId : undefined);
    const type =
      (typeof root.type === 'string' ? root.type : undefined) ??
      (typeof nested?.type === 'string' ? nested.type : undefined);
    const code =
      (typeof root.code === 'string' ? root.code : undefined) ??
      (typeof nested?.code === 'string' ? nested.code : undefined);
    return {
      ...(type ? { upstreamType: redactProviderText(type, apiKey) } : {}),
      ...(code ? { upstreamCode: redactProviderText(code, apiKey) } : {}),
      ...(message ? { upstreamMessage: redactProviderText(message, apiKey) } : {}),
      ...(requestId ? { requestId: redactProviderText(requestId, apiKey) } : {}),
    };
  } catch {
    return safe ? { upstreamMessage: safe } : {};
  }
}

export function redactProviderText(value: string, apiKey: string): string {
  const shortened = value.replace(/\s+/gu, ' ').trim().slice(0, 800);
  const withoutKnownKey = apiKey ? shortened.replaceAll(apiKey, '[REDACTED]') : shortened;
  return withoutKnownKey
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu, 'Bearer [REDACTED]')
    .replace(/\b(api[_-]?key|access[_-]?token|token|authorization)=([^\s&]+)/giu, '$1=[REDACTED]');
}

export function redactProviderEndpoint(endpoint: string, apiKey: string): string {
  try {
    const url = new URL(endpoint);
    return redactProviderText(`${url.origin}${url.pathname}`, apiKey);
  } catch {
    return redactProviderText(endpoint.split('?')[0] ?? endpoint, apiKey);
  }
}

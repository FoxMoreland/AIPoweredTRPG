import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AiProviderError, AnthropicCompatibleProvider } from './index.js';

const request = {
  messages: [
    { role: 'system' as const, content: '遵守世界设定。' },
    { role: 'user' as const, content: '描写庄园前庭。' },
  ],
};

describe('AnthropicCompatibleProvider', () => {
  it('maps system, messages, headers and token usage to the Messages API', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'claude-test',
          content: [{ type: 'text', text: '回应' }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 12, output_tokens: 5 },
        }),
        { status: 200 },
      ),
    );
    const provider = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.test/v1/',
      apiKey: 'secret-key',
      model: 'claude-test',
      timeoutMs: 1000,
      defaultTemperature: 0.4,
      defaultMaxTokens: 2048,
      fetch: fetchMock,
    });

    await expect(provider.generateText(request)).resolves.toMatchObject({
      text: '回应',
      finishReason: 'end_turn',
      usage: { promptTokens: 12, completionTokens: 5 },
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.anthropic.test/v1/messages');
    expect(new Headers(init?.headers).get('x-api-key')).toBe('secret-key');
    expect(new Headers(init?.headers).get('anthropic-version')).toBe('2023-06-01');
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      model: 'claude-test',
      max_tokens: 2048,
      temperature: 0.4,
      system: '遵守世界设定。',
      messages: [{ role: 'user', content: '描写庄园前庭。' }],
    });
    expect(JSON.stringify(body)).not.toContain('secret-key');
  });

  it('uses native JSON schema output and validates the returned text', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: '{"accepted":true}' }],
          stop_reason: 'end_turn',
        }),
        { status: 200 },
      ),
    );
    const provider = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.test/v1',
      apiKey: 'secret-key',
      model: 'claude-test',
      timeoutMs: 1000,
      fetch: fetchMock,
    });
    const schema = z.object({ accepted: z.boolean(), note: z.string().min(2).optional() });

    await expect(provider.generateStructured(request, schema)).resolves.toEqual({
      accepted: true,
    });
    const rawBody = fetchMock.mock.calls[0]?.[1]?.body;
    const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
      output_config: { format: { type: string; schema: Record<string, unknown> } };
      system: string;
    };
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.output_config.format.schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
    });
    expect(JSON.stringify(body.output_config.format.schema)).not.toContain('minLength');
    expect(body.system).toContain('JSON Schema');
  });

  it('adapts Claude Sonnet 5 requests without unsupported sampling parameters', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'claude-sonnet-5',
          content: [{ type: 'text', text: '{"focus":"核验","tone":"克制"}' }],
          stop_reason: 'end_turn',
        }),
        { status: 200 },
      ),
    );
    const provider = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'secret-key',
      model: 'claude-sonnet-5',
      timeoutMs: 1000,
      defaultTemperature: 0.7,
      fetch: fetchMock,
    });

    await expect(
      provider.generateStructuredResult(
        { ...request, temperature: 0.1, maxTokens: 512 },
        z.object({ focus: z.string(), tone: z.string() }),
      ),
    ).resolves.toMatchObject({ value: { focus: '核验', tone: '克制' } });
    const rawBody = fetchMock.mock.calls[0]?.[1]?.body;
    const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as Record<
      string,
      unknown
    >;
    expect(body.model).toBe('claude-sonnet-5');
    expect(body).not.toHaveProperty('temperature');
    expect(body).toMatchObject({
      max_tokens: 512,
      thinking: { type: 'disabled' },
      output_config: { format: { type: 'json_schema' } },
    });
  });

  it('rejects responses without text and normalizes rate limits', async () => {
    const noText = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.test/v1',
      apiKey: 'secret-key',
      model: 'claude-test',
      timeoutMs: 1000,
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(JSON.stringify({ content: [{ type: 'thinking' }] }))),
    });
    await expect(noText.generateText(request)).rejects.toMatchObject({
      code: 'invalid_response',
    });

    const rateLimited = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.test/v1',
      apiKey: 'secret-key',
      model: 'claude-test',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 })),
    });
    await expect(rateLimited.generateText(request)).rejects.toEqual(
      expect.objectContaining<Partial<AiProviderError>>({ code: 'rate_limit' }),
    );
  });

  it('preserves safe upstream validation details in diagnostics', async () => {
    const provider = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'secret-key',
      model: 'claude-sonnet-5',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            type: 'error',
            error: {
              type: 'invalid_request_error',
              message:
                'temperature: non-default sampling parameters are not supported (secret-key)',
            },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      ),
    });

    const error = await provider.generateText(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiProviderError);
    if (!(error instanceof AiProviderError)) throw new Error('expected provider error');
    expect(error.code).toBe('invalid_response');
    expect(error.message).toContain('non-default sampling parameters');
    expect(error.message).not.toContain('secret-key');
  });

  it('preserves non-json gateway errors and request metadata', async () => {
    const provider = new AnthropicCompatibleProvider({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'secret-key',
      model: 'claude-sonnet-5',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response('upstream error: do request failed secret-key', {
          status: 500,
          headers: { 'content-type': 'text/plain', 'x-request-id': 'req_abc' },
        }),
      ),
    });

    const error = await provider.generateText(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiProviderError);
    if (!(error instanceof AiProviderError)) throw new Error('expected provider error');
    expect(error.code).toBe('service_unavailable');
    expect(error.statusCode).toBe(500);
    expect(error.endpoint).toBe('https://api.anthropic.com/v1/messages');
    expect(error.requestId).toBe('req_abc');
    expect(error.upstreamMessage).toContain('upstream error');
    expect(error.upstreamMessage).not.toContain('secret-key');
  });
});

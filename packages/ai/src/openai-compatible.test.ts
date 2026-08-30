import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AiProviderError, OpenAiCompatibleProvider } from './index.js';

const request = { messages: [{ role: 'user' as const, content: '测试' }] };

describe('OpenAiCompatibleProvider', () => {
  it('maps requests without leaking the key into the payload', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'test-model',
          choices: [{ message: { content: '回应' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1/',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      defaultTemperature: 0.4,
      defaultMaxTokens: 2048,
      fetch: fetchMock,
    });

    const result = await provider.generateText(request);
    const [, init] = fetchMock.mock.calls[0] ?? [];

    expect(result.text).toBe('回应');
    expect(init?.body).toBeTypeOf('string');
    expect(init?.body as string).not.toContain('secret-key');
    expect(JSON.parse(init?.body as string) as unknown).toMatchObject({
      temperature: 0.4,
      max_tokens: 2048,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.test/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('validates structured responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: '{"accepted":true}' } }] }), {
        status: 200,
      }),
    );
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: fetchMock,
    });

    await expect(
      provider.generateStructured(request, z.object({ accepted: z.boolean() })),
    ).resolves.toEqual({ accepted: true });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const body = JSON.parse(init?.body as string) as {
      response_format: unknown;
      messages: Array<{ content: string }>;
    };
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0]?.content).toContain('JSON Schema');
    expect(body.messages[0]?.content).toContain('accepted');
  });

  it.each([
    ['Markdown代码块', '```json\n{"accepted":true}\n```'],
    ['思考过程和说明文字', '<think>先分析。</think>\n结果如下：{"accepted":true}'],
    ['常见外层包装', '{"result":{"accepted":true}}'],
  ])('safely extracts structured JSON from %s', async (_label, content) => {
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }),
        ),
    });

    await expect(
      provider.generateStructured(request, z.object({ accepted: z.boolean() })),
    ).resolves.toEqual({ accepted: true });
  });

  it('reports schema paths without returning model response content', async () => {
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"private":"must-not-leak"}' } }],
          }),
          { status: 200 },
        ),
      ),
    });

    try {
      await provider.generateStructured(request, z.object({ accepted: z.boolean() }));
      throw new Error('expected structured response to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AiProviderError);
      const failure = error as AiProviderError;
      expect(failure.code).toBe('invalid_response');
      expect(failure.message).toContain('accepted');
      expect(failure.message).not.toContain('must-not-leak');
    }
  });

  it('normalizes authentication errors', async () => {
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 })),
    });

    await expect(provider.generateText(request)).rejects.toMatchObject({
      code: 'authentication',
    });
  });

  it('preserves safe text/plain upstream errors without leaking keys', async () => {
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://gateway.example/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        new Response('upstream error: do request failed secret-key', {
          status: 500,
          headers: { 'content-type': 'text/plain', 'x-request-id': 'req_123' },
        }),
      ),
    });

    const error = await provider.generateText(request).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiProviderError);
    if (!(error instanceof AiProviderError)) throw new Error('expected provider error');
    expect(error.code).toBe('service_unavailable');
    expect(error.statusCode).toBe(500);
    expect(error.provider).toBe('openai-compatible');
    expect(error.endpoint).toBe('https://gateway.example/v1/chat/completions');
    expect(error.requestId).toBe('req_123');
    expect(error.upstreamMessage).toContain('upstream error');
    expect(error.message).not.toContain('secret-key');
    expect(error.upstreamMessage).not.toContain('secret-key');
  });

  it('omits native response_format in prompt-only structured mode', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: '{"accepted":true}' } }] }), {
        status: 200,
      }),
    );
    const provider = new OpenAiCompatibleProvider({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret-key',
      model: 'test-model',
      timeoutMs: 1000,
      fetch: fetchMock,
    });

    await provider.generateStructuredResult(
      { ...request, structuredOutputMode: 'prompt' },
      z.object({ accepted: z.boolean() }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body).not.toHaveProperty('response_format');
  });
});

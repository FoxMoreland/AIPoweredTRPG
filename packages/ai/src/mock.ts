import type { z } from 'zod';

import type {
  AiCapabilities,
  AiProvider,
  AiRequest,
  AiStructuredResult,
  AiTextResult,
} from './types.js';

export class MockAiProvider implements AiProvider {
  readonly id = 'mock';
  readonly capabilities: AiCapabilities = {
    textGeneration: true,
    structuredGeneration: true,
    streaming: false,
    toolCalls: false,
  };

  constructor(private readonly response = '模型尚未接入。') {}

  async generateText(request: AiRequest): Promise<AiTextResult> {
    void request;
    return Promise.resolve({ text: this.response, model: 'mock', finishReason: 'stop' });
  }

  async generateStructured<T>(request: AiRequest, schema: z.ZodType<T>): Promise<T> {
    return (await this.generateStructuredResult(request, schema)).value;
  }

  async generateStructuredResult<T>(
    request: AiRequest,
    schema: z.ZodType<T>,
  ): Promise<AiStructuredResult<T>> {
    void request;
    const value = schema.parse(JSON.parse(this.response) as unknown);
    return Promise.resolve({
      value,
      model: 'mock',
      finishReason: 'stop',
      returnedFields:
        typeof value === 'object' && value !== null && !Array.isArray(value)
          ? Object.keys(value).sort()
          : [],
    });
  }
}

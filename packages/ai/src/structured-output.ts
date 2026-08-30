import { z } from 'zod';

import { AiProviderError, type AiRequest } from './types.js';

export function withSchemaInstruction<T>(request: AiRequest, schema: z.ZodType<T>): AiRequest {
  const schemaInstruction = [
    '结构化输出契约：最终答案必须是单个JSON对象，不要使用Markdown代码块，不要添加解释或思考过程。',
    '字段名称、类型、枚举值和必填项必须严格遵循以下JSON Schema：',
    JSON.stringify(z.toJSONSchema(schema)),
  ].join('\n');
  const [first, ...rest] = request.messages;
  const messages =
    first?.role === 'system'
      ? [{ ...first, content: `${first.content}\n\n${schemaInstruction}` }, ...rest]
      : [{ role: 'system' as const, content: schemaInstruction }, ...request.messages];
  return { ...request, messages };
}

export function parseStructuredResponse<T>(text: string, schema: z.ZodType<T>): T {
  let firstSchemaError: z.ZodError<T> | null = null;
  let parsedJson = false;

  for (const candidate of jsonCandidates(text)) {
    let value: unknown;
    try {
      value = JSON.parse(candidate) as unknown;
      parsedJson = true;
    } catch {
      continue;
    }

    for (const possibleValue of unwrapCandidates(value)) {
      const parsed = schema.safeParse(possibleValue);
      if (parsed.success) return parsed.data;
      firstSchemaError ??= parsed.error;
    }
  }

  if (!parsedJson) {
    throw new AiProviderError('invalid_response', '模型返回内容中未找到合法JSON对象。');
  }
  const issues = (firstSchemaError?.issues ?? [])
    .slice(0, 5)
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '<root>'}：${issue.message}`)
    .join('；');
  throw new AiProviderError(
    'invalid_response',
    issues ? `模型返回的JSON字段不符合要求：${issues}` : '模型返回的JSON字段不符合要求。',
    firstSchemaError ? { cause: firstSchemaError } : undefined,
  );
}

export function topLevelFields(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  return Object.keys(value).sort();
}

function jsonCandidates(text: string): string[] {
  const normalized = text.replace(/^\uFEFF/u, '').trim();
  const candidates = new Set<string>();
  if (normalized) candidates.add(normalized);

  const withoutThinking = normalized.replace(/<think>[\s\S]*?<\/think>/giu, '').trim();
  if (withoutThinking) candidates.add(withoutThinking);

  for (const source of [normalized, withoutThinking]) {
    for (const match of source.matchAll(/```(?:json)?\s*([\s\S]*?)```/giu)) {
      const fenced = match[1]?.trim();
      if (fenced) candidates.add(fenced);
    }
    for (const object of balancedJsonObjects(source)) candidates.add(object);
  }
  return [...candidates];
}

function balancedJsonObjects(text: string): string[] {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (start < 0) {
      if (character === '{') {
        start = index;
        depth = 1;
      }
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        objects.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return objects;
}

function unwrapCandidates(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [value];
  const record = value as Record<string, unknown>;
  return [value, record.result, record.data, record.output, record.response].filter(
    (candidate) => candidate !== undefined,
  );
}

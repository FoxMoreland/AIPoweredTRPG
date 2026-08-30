import type { ModelProviderProtocol, ModelTaskRole } from '@aipowered-trpg/domain';

import { Input, Label, Select } from '../../components/ui/primitives';
import {
  LOW_TEMPERATURE_HINT,
  LOW_TEMPERATURE_ROLES,
  SONNET5_HINT,
  isClaudeSonnet5Config,
  providerLabels,
  type EditableRole,
} from './roles';

/** 单个职责的参数表单：协议、地址、密钥、模型与采样参数。 */
export function RoleFieldsGrid({
  role,
  config,
  onPatch,
  onUpdateProvider,
}: {
  role: ModelTaskRole;
  config: EditableRole;
  onPatch: (fields: Partial<EditableRole>) => void;
  onUpdateProvider: (role: ModelTaskRole, provider: ModelProviderProtocol) => void;
}) {
  const sonnet5 = isClaudeSonnet5Config(config);
  const fallback = config.fallback;

  return (
    <div className="grid gap-4 border-t border-line px-4 py-4 md:grid-cols-2 xl:grid-cols-3">
      <div className="space-y-1.5">
        <Label>接口协议</Label>
        <Select
          value={config.provider}
          onChange={(event) => onUpdateProvider(role, event.target.value as ModelProviderProtocol)}
        >
          {Object.entries(providerLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>API 基础 URL</Label>
        <Input
          type="url"
          required
          value={config.baseUrl}
          onChange={(event) => onPatch({ baseUrl: event.target.value })}
          placeholder={
            config.provider === 'anthropic-compatible'
              ? 'https://api.anthropic.com/v1'
              : 'https://provider.example/v1'
          }
        />
      </div>
      <div className="space-y-1.5">
        <Label>API Key</Label>
        <Input
          type="password"
          required={!config.apiKeyConfigured}
          value={config.apiKey}
          onChange={(event) => onPatch({ apiKey: event.target.value })}
          placeholder={config.apiKeyHint ?? '仅在保存时发送'}
          autoComplete="new-password"
        />
      </div>
      <div className="space-y-1.5">
        <Label>模型名</Label>
        <Input
          required
          value={config.model}
          onChange={(event) => onPatch({ model: event.target.value })}
          placeholder="model-name"
        />
      </div>
      <div className="space-y-1.5">
        <Label>超时（毫秒）</Label>
        <Input
          type="number"
          min={1000}
          max={300000}
          required
          value={config.timeoutMs}
          onChange={(event) => onPatch({ timeoutMs: Number(event.target.value) })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>温度</Label>
        <Input
          type="number"
          min={0}
          max={config.provider === 'anthropic-compatible' ? 1 : 2}
          step={0.1}
          required
          disabled={sonnet5}
          value={config.temperature}
          onChange={(event) => onPatch({ temperature: Number(event.target.value) })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>最大输出 Token</Label>
        <Input
          type="number"
          min={1}
          max={131072}
          required
          value={config.maxOutputTokens}
          onChange={(event) => onPatch({ maxOutputTokens: Number(event.target.value) })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>上下文窗口</Label>
        <Input
          type="number"
          min={1024}
          max={4000000}
          required
          value={config.contextWindow}
          onChange={(event) => onPatch({ contextWindow: Number(event.target.value) })}
        />
      </div>
      <label className="flex cursor-pointer items-center gap-2.5 self-end pb-2 text-[13px] text-muted">
        <input
          type="checkbox"
          className="h-4 w-4 accent-gold"
          checked={config.structuredOutput}
          onChange={(event) => onPatch({ structuredOutput: event.target.checked })}
        />
        支持结构化输出
      </label>
      {config.structuredOutput && (
        <div className="space-y-1.5">
          <Label>结构化输出模式</Label>
          <Select
            value={config.structuredOutputMode}
            onChange={(event) =>
              onPatch({
                structuredOutputMode: event.target.value as 'auto' | 'native' | 'prompt',
              })
            }
          >
            <option value="auto">自动（优先原生，失败时可修复）</option>
            <option value="native">原生结构化</option>
            <option value="prompt">仅提示词 JSON</option>
          </Select>
        </div>
      )}
      <div className="space-y-2 rounded-md border border-gold/25 bg-gold/5 p-3 md:col-span-2 xl:col-span-3">
        <div className="flex items-center justify-between gap-3">
          <Label>备用模型（仅失败恢复时使用）</Label>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              className="h-4 w-4 accent-gold"
              checked={Boolean(fallback)}
              onChange={(event) =>
                onPatch({
                  fallback: event.target.checked
                    ? {
                        provider: config.provider,
                        baseUrl: config.baseUrl,
                        model: config.model,
                        timeoutMs: config.timeoutMs,
                        temperature: config.temperature,
                        maxOutputTokens: config.maxOutputTokens,
                        contextWindow: config.contextWindow,
                        structuredOutput: config.structuredOutput,
                        structuredOutputMode: config.structuredOutputMode ?? 'auto',
                        apiKey: '',
                        apiKeyConfigured: false,
                        apiKeyHint: null,
                      }
                    : null,
                })
              }
            />
            启用备用
          </label>
        </div>
        {fallback && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Input
              value={fallback.baseUrl}
              onChange={(event) =>
                onPatch({ fallback: { ...fallback, baseUrl: event.target.value } })
              }
              placeholder="备用 API 基础 URL"
              aria-label="备用模型 API 基础 URL"
            />
            <Input
              value={fallback.model}
              onChange={(event) =>
                onPatch({ fallback: { ...fallback, model: event.target.value } })
              }
              placeholder="备用模型名"
              aria-label="备用模型名"
            />
            <Input
              type="password"
              value={fallback.apiKey}
              onChange={(event) =>
                onPatch({ fallback: { ...fallback, apiKey: event.target.value } })
              }
              placeholder={fallback.apiKeyHint ?? '备用 API Key'}
              aria-label="备用模型 API Key"
              autoComplete="new-password"
            />
            <Select
              value={fallback.provider}
              onChange={(event) =>
                onPatch({
                  fallback: {
                    ...fallback,
                    provider: event.target.value as ModelProviderProtocol,
                    temperature:
                      event.target.value === 'anthropic-compatible'
                        ? Math.min(fallback.temperature, 1)
                        : fallback.temperature,
                  },
                })
              }
              aria-label="备用模型接口协议"
            >
              {Object.entries(providerLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      {sonnet5 && (
        <p className="text-xs leading-relaxed text-gold/80 md:col-span-2 xl:col-span-3">
          {SONNET5_HINT}
        </p>
      )}
      {LOW_TEMPERATURE_ROLES.includes(role) && (
        <p className="text-xs leading-relaxed text-dim md:col-span-2 xl:col-span-3">
          {LOW_TEMPERATURE_HINT}
        </p>
      )}
    </div>
  );
}

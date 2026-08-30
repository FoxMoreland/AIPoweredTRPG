import {
  AnthropicCompatibleProvider,
  OpenAiCompatibleProvider,
  type AiProvider,
} from '@aipowered-trpg/ai';
import type { ModelRoleConfigInput, ModelTaskRole } from '@aipowered-trpg/domain';

import type { ServerConfig } from './config.js';
import type { ModelProfileStore } from './model-profile-store.js';

export class ModelProviderRegistry {
  constructor(
    private readonly profiles: ModelProfileStore,
    private readonly environmentFallback: ServerConfig['ai'],
  ) {}

  async providerFor(
    role: ModelTaskRole,
    profileId?: string | null,
    source: 'primary' | 'fallback' = 'primary',
  ): Promise<AiProvider | null> {
    const roleConfig = profileId
      ? await this.profiles.resolveRole(profileId, role, source)
      : await this.profiles.resolveActiveRole(role, source);
    if (roleConfig) {
      const config = {
        baseUrl: roleConfig.baseUrl,
        apiKey: roleConfig.apiKey,
        model: roleConfig.model,
        timeoutMs: roleConfig.timeoutMs,
        defaultTemperature: roleConfig.temperature,
        defaultMaxTokens: roleConfig.maxOutputTokens,
        structuredGeneration: roleConfig.structuredOutput,
        ...(roleConfig.structuredOutputMode
          ? { structuredOutputMode: roleConfig.structuredOutputMode }
          : {}),
      };
      return roleConfig.provider === 'anthropic-compatible'
        ? new AnthropicCompatibleProvider(config)
        : new OpenAiCompatibleProvider(config);
    }
    if (source === 'fallback') return null;
    if (!this.environmentFallback) return null;
    return new OpenAiCompatibleProvider(this.environmentFallback);
  }

  async limitsFor(
    role: ModelTaskRole,
    profileId?: string | null,
    source: 'primary' | 'fallback' = 'primary',
  ) {
    const config = profileId
      ? await this.profiles.resolveRole(profileId, role, source)
      : await this.profiles.resolveActiveRole(role, source);
    if (config) {
      return {
        model: config.model,
        provider: config.provider,
        baseUrl: config.baseUrl,
        timeoutMs: config.timeoutMs,
        contextWindow: config.contextWindow,
        maxOutputTokens: config.maxOutputTokens,
        structuredOutputMode: config.structuredOutputMode,
      };
    }
    if (source === 'fallback') return null;
    return this.environmentFallback
      ? {
          model: this.environmentFallback.model,
          provider: 'openai-compatible' as const,
          baseUrl: this.environmentFallback.baseUrl,
          timeoutMs: this.environmentFallback.timeoutMs,
          contextWindow: 128000,
          maxOutputTokens: 4096,
          structuredOutputMode: 'auto' as const,
        }
      : null;
  }

  async describeRole(
    role: ModelTaskRole,
    profileId?: string | null,
    source: 'primary' | 'fallback' = 'primary',
  ): Promise<(ModelRoleConfigInput & { apiKey?: string }) | null> {
    return profileId
      ? this.profiles.resolveRole(profileId, role, source)
      : this.profiles.resolveActiveRole(role, source);
  }
}

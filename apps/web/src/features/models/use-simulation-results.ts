import { useCallback, useState } from 'react';
import {
  ModelProfileSimulationResponseSchema,
  type ModelProfileSimulationResponse,
} from '@aipowered-trpg/domain';

const SIMULATION_STORAGE_KEY = 'aipowered-trpg.model-simulation-results.v1';

function loadSimulationResults(): Record<string, ModelProfileSimulationResponse> {
  if (typeof window === 'undefined') return {};
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(SIMULATION_STORAGE_KEY) ?? '{}',
    ) as unknown;
    if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {};
    return Object.fromEntries(
      Object.entries(stored).flatMap(([profileId, value]) => {
        const parsed = ModelProfileSimulationResponseSchema.safeParse(value);
        return parsed.success && parsed.data.profileId === profileId
          ? [[profileId, parsed.data]]
          : [];
      }),
    );
  } catch {
    return {};
  }
}

function persistSimulationResults(results: Record<string, ModelProfileSimulationResponse>): void {
  try {
    window.localStorage.setItem(SIMULATION_STORAGE_KEY, JSON.stringify(results));
  } catch {
    // 浏览器禁用或耗尽本地存储时，当前页面内的报告仍然保留。
  }
}

/** 整套方案模拟运行报告：按方案 ID 保存在 localStorage 中。 */
export function useSimulationResults() {
  const [results, setResults] =
    useState<Record<string, ModelProfileSimulationResponse>>(loadSimulationResults);

  const storeResult = useCallback((result: ModelProfileSimulationResponse) => {
    setResults((current) => {
      const next = { ...current, [result.profileId]: result };
      persistSimulationResults(next);
      return next;
    });
  }, []);

  const removeResult = useCallback((profileId: string) => {
    setResults((current) => {
      const next = { ...current };
      delete next[profileId];
      persistSimulationResults(next);
      return next;
    });
  }, []);

  return { results, storeResult, removeResult };
}

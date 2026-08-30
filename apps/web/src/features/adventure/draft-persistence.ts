import type { PlayerInputMode } from '@aipowered-trpg/domain';
import { useCallback, useEffect, useState } from 'react';

import type { MoveDraft } from '../../stores/ui-store';
import {
  loadNarrativeControls,
  saveNarrativeControls,
  subscribeNarrativeControls,
} from './narrative-controls';

/** 与旧版保持一致的草稿本地存储键，升级前端后草稿不丢失。 */
const ADVENTURE_DRAFTS_KEY = 'aipowered-trpg.adventure-drafts.v1';

export interface AdventureDraft {
  text: string;
  inputMode: PlayerInputMode;
  freedom: number;
  detail: number;
}

export const DEFAULT_ADVENTURE_DRAFT: AdventureDraft = {
  text: '',
  inputMode: 'action',
  freedom: 50,
  detail: 50,
};

export function loadAdventureDrafts(): Record<string, AdventureDraft> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ADVENTURE_DRAFTS_KEY) ?? '{}') as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter((entry): entry is [string, AdventureDraft] => {
          const value = entry[1] as Partial<AdventureDraft> | null;
          return Boolean(
            value &&
            typeof value.text === 'string' &&
            (value.inputMode === 'story' || value.inputMode === 'action') &&
            validDraftAxis(value.freedom),
          );
        })
        .map(([sessionId, value]) => [
          sessionId,
          { ...value, detail: validDraftAxis(value.detail) ? value.detail : 50 },
        ]),
    );
  } catch {
    return {};
  }
}

export function storeAdventureDrafts(
  drafts: Record<string, AdventureDraft>,
): Record<string, AdventureDraft> {
  try {
    window.localStorage.setItem(ADVENTURE_DRAFTS_KEY, JSON.stringify(drafts));
  } catch {
    // 浏览器拒绝本地存储时仍保留当前页面内的草稿状态。
  }
  return drafts;
}

function validDraftAxis(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

/**
 * 管理按会话隔离的输入草稿；自由度/细节度变化时同步到 narrative-controls 存储，
 * 使其他页面（地图移动预填等）读取到一致设置。
 */
export function useAdventureDrafts(prefillMove: MoveDraft | null) {
  const [drafts, setDrafts] = useState<Record<string, AdventureDraft>>(() => {
    const current = loadAdventureDrafts();
    if (!prefillMove) return current;
    const controls = loadNarrativeControls(prefillMove.sessionId);
    return storeAdventureDrafts({
      ...current,
      [prefillMove.sessionId]: {
        ...(current[prefillMove.sessionId] ?? DEFAULT_ADVENTURE_DRAFT),
        inputMode: 'action',
        text: `前往「${prefillMove.locationName}」`,
        freedom: controls.freedom,
        detail: controls.detail,
      },
    });
  });

  useEffect(
    () =>
      subscribeNarrativeControls((sessionId, controls) => {
        setDrafts((current) => {
          const existing = current[sessionId];
          if (!existing) return current;
          return storeAdventureDrafts({
            ...current,
            [sessionId]: { ...existing, ...controls },
          });
        });
      }),
    [],
  );

  const updateDraft = useCallback((sessionId: string, patch: Partial<AdventureDraft>) => {
    setDrafts((current) => {
      const next = {
        ...current,
        [sessionId]: { ...(current[sessionId] ?? DEFAULT_ADVENTURE_DRAFT), ...patch },
      };
      const merged = next[sessionId]!;
      if ('freedom' in patch || 'detail' in patch)
        saveNarrativeControls(sessionId, {
          freedom: merged.freedom,
          detail: merged.detail,
        });
      return storeAdventureDrafts(next);
    });
  }, []);

  const ensureDraft = useCallback((sessionId: string, fallback: AdventureDraft) => {
    setDrafts((current) => {
      if (current[sessionId]) return current;
      return storeAdventureDrafts({ ...current, [sessionId]: fallback });
    });
  }, []);

  const clearDraft = useCallback((sessionId: string) => {
    setDrafts((current) => {
      const next = { ...current };
      delete next[sessionId];
      return storeAdventureDrafts(next);
    });
  }, []);

  return { drafts, updateDraft, ensureDraft, clearDraft };
}

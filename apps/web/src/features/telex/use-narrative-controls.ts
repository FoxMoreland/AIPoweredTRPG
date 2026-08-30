import { useEffect, useState } from 'react';

import {
  DEFAULT_NARRATIVE_CONTROLS,
  loadNarrativeControls,
  saveNarrativeControls,
  subscribeNarrativeControls,
  type NarrativeControls,
} from './narrative-controls';

/**
 * 按存档维护叙事自由度/细节度：本地存储持久化，并与其他页面（如冒险页）实时同步。
 */
export function useNarrativeControls(sessionId: string) {
  const [controlsBySession, setControlsBySession] = useState<Record<string, NarrativeControls>>({});

  useEffect(
    () =>
      subscribeNarrativeControls((changedSessionId, next) => {
        setControlsBySession((current) => ({ ...current, [changedSessionId]: next }));
      }),
    [],
  );

  const controls = sessionId
    ? (controlsBySession[sessionId] ?? loadNarrativeControls(sessionId))
    : DEFAULT_NARRATIVE_CONTROLS;

  function updateControls(patch: Partial<NarrativeControls>) {
    if (!sessionId) return;
    const next = { ...controls, ...patch };
    setControlsBySession((current) => ({ ...current, [sessionId]: next }));
    saveNarrativeControls(sessionId, next);
  }

  return { controls, updateControls };
}

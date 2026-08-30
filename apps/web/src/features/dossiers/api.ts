import {
  PlayerCharacterDossierSchema,
  PlayerCharacterListResponseSchema,
} from '@aipowered-trpg/domain';
import { useQuery } from '@tanstack/react-query';

import { requestJson } from '../../lib/api';

export const dossierKeys = {
  characters: (sessionId: string) => ['sessions', sessionId, 'characters'] as const,
  character: (sessionId: string, characterId: string) =>
    ['sessions', sessionId, 'characters', characterId] as const,
};

export function useCharacterListQuery(sessionId: string | null) {
  return useQuery({
    queryKey: dossierKeys.characters(sessionId ?? 'none'),
    enabled: Boolean(sessionId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/characters`,
        PlayerCharacterListResponseSchema,
      ),
  });
}

export function useCharacterDossierQuery(sessionId: string | null, characterId: string | null) {
  return useQuery({
    queryKey: dossierKeys.character(sessionId ?? 'none', characterId ?? 'none'),
    enabled: Boolean(sessionId && characterId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/characters/${encodeURIComponent(characterId!)}`,
        PlayerCharacterDossierSchema,
      ),
  });
}

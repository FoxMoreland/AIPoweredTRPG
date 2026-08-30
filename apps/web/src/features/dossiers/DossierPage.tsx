import { UserRoundSearch } from 'lucide-react';
import { useState } from 'react';

import { useSessionsQuery } from '../../api/queries';
import { ErrorPanel, Label, Select, Skeleton } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import { useCharacterDossierQuery, useCharacterListQuery } from './api';
import { CharacterTabs } from './CharacterTabs';
import { DossierSheet, DossierSheetSkeleton } from './DossierSheet';

/** 角色档案页：按存档浏览已解锁人物，查看分区、关系、事件与态度。 */
export function DossierPage() {
  const sessionsQuery = useSessionsQuery();
  const sessions = sessionsQuery.data?.sessions ?? [];

  // 状态仅存用户显式选择；未选择时渲染期回落到第一个存档。
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const sessionId = selectedSessionId || sessions[0]?.id || '';

  const charactersQuery = useCharacterListQuery(sessionId || null);
  const characters = charactersQuery.data?.characters ?? [];

  // 保留已选人物；若当前存档没有该人物则回退到第一个。
  const [selectedCharacterId, setSelectedCharacterId] = useState('');
  const activeCharacterId = characters.some((item) => item.characterId === selectedCharacterId)
    ? selectedCharacterId
    : (characters[0]?.characterId ?? '');

  const dossierQuery = useCharacterDossierQuery(sessionId || null, activeCharacterId || null);
  const loadingCharacters = charactersQuery.isPending && Boolean(sessionId);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            CHARACTER DOSSIERS
          </p>
          <h1 className="font-serif-cn text-3xl font-bold text-ink">角色档案</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            只有正式相遇或从可靠资料中确认过的人物才会出现；内容会随相处与调查逐步解锁。
          </p>
        </div>
        {sessions.length > 0 && (
          <Label className="flex w-64 flex-col gap-1.5">
            <span>冒险存档</span>
            <Select
              value={sessionId}
              onChange={(event) => setSelectedSessionId(event.target.value)}
            >
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.title}
                </option>
              ))}
            </Select>
          </Label>
        )}
      </header>

      {sessionsQuery.isError && <ErrorPanel message={errorMessage(sessionsQuery.error)} />}

      {sessionsQuery.isPending && (
        <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]" aria-live="polite">
          <div className="space-y-2">
            <Skeleton className="h-[5.25rem]" />
            <Skeleton className="h-[5.25rem]" />
            <Skeleton className="h-[5.25rem]" />
          </div>
          <Skeleton className="h-[32rem]" />
        </div>
      )}

      {!sessionsQuery.isPending && sessions.length === 0 && (
        <div className="panel flex flex-col items-center gap-3 p-12 text-center">
          <UserRoundSearch size={36} className="text-gold/70" />
          <h2 className="font-serif-cn text-xl font-semibold text-ink">还没有冒险存档</h2>
          <p className="text-sm text-muted">创建存档后，遇见的人物会在这里出现。</p>
        </div>
      )}

      {sessions.length > 0 && (
        <>
          {charactersQuery.isError && <ErrorPanel message={errorMessage(charactersQuery.error)} />}

          {loadingCharacters && (
            <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]" aria-live="polite">
              <div className="space-y-2">
                <Skeleton className="h-[5.25rem]" />
                <Skeleton className="h-[5.25rem]" />
              </div>
              <Skeleton className="h-[32rem]" />
            </div>
          )}

          {charactersQuery.isSuccess && characters.length === 0 && (
            <div className="panel flex flex-col items-center gap-3 p-12 text-center">
              <UserRoundSearch size={32} className="text-gold/70" />
              <p className="text-sm text-muted">尚未正式遇见任何可记录的人物。</p>
            </div>
          )}

          {characters.length > 0 && (
            <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
              <CharacterTabs
                characters={characters}
                selectedId={activeCharacterId}
                onSelect={setSelectedCharacterId}
              />
              {dossierQuery.isError ? (
                <ErrorPanel message={errorMessage(dossierQuery.error)} />
              ) : dossierQuery.data ? (
                <DossierSheet dossier={dossierQuery.data} />
              ) : (
                <DossierSheetSkeleton />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { TerminalSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { useHealthQuery, useSessionsQuery } from '../../api/queries';
import { ErrorPanel, Label, Select, Skeleton } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import {
  useSaveTelexDraftMutation,
  useSendTelexMessageMutation,
  useTelexContactsQuery,
  useTelexMessagesQuery,
} from './api';
import { TelexContactList } from './TelexContactList';
import { TelexControls } from './TelexControls';
import { TelexThread } from './TelexThread';
import { useNarrativeControls } from './use-narrative-controls';

const DRAFT_SAVE_DELAY_MS = 400;

/** 角色电报页：联系人列表、往来电报、自动保存草稿与叙事控制。 */
export function TelexPage() {
  const sessionsQuery = useSessionsQuery();
  const healthQuery = useHealthQuery();
  const communicationLabel = healthQuery.data?.world.presentation.communicationLabel ?? '通信';
  const sessions = sessionsQuery.data?.sessions ?? [];

  // 状态仅存用户显式选择；未选择时渲染期回落到第一个存档。
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const sessionId = selectedSessionId || sessions[0]?.id || '';

  const contactsQuery = useTelexContactsQuery(sessionId || null);
  const contacts = contactsQuery.data?.contacts ?? [];

  // 保留已选联系人；若当前存档没有该联系人则回退到第一个。
  const [selectedContactId, setSelectedContactId] = useState('');
  const activeContactId = contacts.some((item) => item.characterId === selectedContactId)
    ? selectedContactId
    : (contacts[0]?.characterId ?? '');
  const contact = contacts.find((item) => item.characterId === activeContactId) ?? null;

  const messagesQuery = useTelexMessagesQuery(sessionId || null, activeContactId || null);
  const { controls, updateControls } = useNarrativeControls(sessionId);

  const [draftState, setDraftState] = useState<{ key: string; value: string }>(() => ({
    key: `${sessionId}|${activeContactId}`,
    value: contacts.find((item) => item.characterId === activeContactId)?.draft ?? '',
  }));
  const saveDraft = useSaveTelexDraftMutation();
  const sendMessage = useSendTelexMessageMutation();
  const saveTimer = useRef<number | null>(null);

  // 切换联系人或存档时，取消未落盘的定时保存，并载入该联系人已保存的草稿（渲染期状态调整模式）。
  const draftKey = `${sessionId}|${activeContactId}`;
  if (draftState.key !== draftKey) {
    setDraftState({
      key: draftKey,
      value: contacts.find((item) => item.characterId === activeContactId)?.draft ?? '',
    });
  }
  const draft = draftState.value;

  useEffect(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
  }, [activeContactId, sessionId]);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    },
    [],
  );

  function handleDraftChange(next: string) {
    setDraftState((current) => ({ ...current, value: next }));
    if (!sessionId || !activeContactId) return;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      saveDraft.mutate(
        { sessionId, contactId: activeContactId, body: next },
        {
          onError: (error) => toast.error('保存电报草稿失败', { description: errorMessage(error) }),
        },
      );
    }, DRAFT_SAVE_DELAY_MS);
  }

  function handleSend() {
    if (!sessionId || !activeContactId || !draft.trim()) return;
    sendMessage.mutate(
      {
        sessionId,
        contactId: activeContactId,
        body: draft.trim(),
        freedom: controls.freedom,
        detail: controls.detail,
      },
      {
        onSuccess: (accepted) => {
          setDraftState((current) => ({ ...current, value: '' }));
          toast.success(
            `${communicationLabel}已进入回合处理队列（${accepted.attemptId.slice(0, 8)}）。正文成功后才会正式发出。`,
          );
        },
        onError: (error) => toast.error('发送电报失败', { description: errorMessage(error) }),
      },
    );
  }

  const contactsLoading = contactsQuery.isPending && Boolean(sessionId);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            PRIVATE COMMUNICATION
          </p>
          <h1 className="font-serif-cn text-3xl font-bold text-ink">角色{communicationLabel}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            {communicationLabel}是会推进时间并影响关系与剧情的正式行动；草稿不会消耗回合。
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
        <div className="space-y-3" aria-live="polite">
          <Skeleton className="h-40" />
          <Skeleton className="h-80" />
        </div>
      )}

      {!sessionsQuery.isPending && sessions.length === 0 && (
        <div className="panel flex flex-col items-center gap-3 p-12 text-center">
          <TerminalSquare size={36} className="text-gold/70" />
          <h2 className="font-serif-cn text-xl font-semibold text-ink">还没有冒险存档</h2>
          <p className="text-sm text-muted">创建存档后，取得号码的角色会出现在这里。</p>
        </div>
      )}

      {sessionId && (
        <>
          <TelexControls controls={controls} onChange={updateControls} />

          {contactsQuery.isError && <ErrorPanel message={errorMessage(contactsQuery.error)} />}

          {contactsLoading && (
            <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]" aria-live="polite">
              <div className="space-y-2">
                <Skeleton className="h-[3.25rem]" />
                <Skeleton className="h-[3.25rem]" />
              </div>
              <Skeleton className="h-96" />
            </div>
          )}

          {contactsQuery.isSuccess && contacts.length === 0 && (
            <div className="panel flex flex-col items-center gap-3 p-12 text-center">
              <TerminalSquare size={32} className="text-gold/70" />
              <p className="text-sm text-muted">尚未取得任何角色的电报号码。</p>
            </div>
          )}

          {contacts.length > 0 && (
            <div className="grid items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
              <TelexContactList
                contacts={contacts}
                selectedId={activeContactId}
                onSelect={setSelectedContactId}
              />
              {contact && (
                <TelexThread
                  contact={contact}
                  messages={messagesQuery.data?.messages ?? []}
                  loading={messagesQuery.isPending}
                  draft={draft}
                  sending={sendMessage.isPending}
                  onDraftChange={handleDraftChange}
                  onSend={handleSend}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { useQueryClient } from '@tanstack/react-query';
import type { TurnAttempt } from '@aipowered-trpg/domain';
import { PanelBottomOpen, PanelRightOpen, Play, Plus, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '../../components/ui/button';
import { ErrorPanel, Skeleton } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import type { MoveDraft } from '../../stores/ui-store';
import {
  invalidateSessionQueries,
  NO_UNDO_AVAILABILITY,
  useAttemptDiagnosticsQuery,
  useAttemptRecoveryQuery,
  useContinuityDraftQuery,
  useUndoSessionMutation,
} from './api';
import {
  BlockedContinuityDraftDialog,
  ContinuityDraftWarningDialog,
} from './ContinuityDraftDialogs';
import { DEFAULT_ADVENTURE_DRAFT, useAdventureDrafts } from './draft-persistence';
import { DiagnosticsDialog } from './DiagnosticsDialog';
import { loadNarrativeControls } from './narrative-controls';
import { PlayerInput } from './PlayerInput';
import { SceneHeader } from './SceneHeader';
import { NewSessionDialog, RenameSessionDialog, SessionSwitcher } from './SessionSwitcher';
import { SessionStateRail } from './SessionStateRail';
import { TurnFailurePanel } from './TurnFailurePanel';
import { TurnNarrative } from './TurnNarrative';
import { useAdventureSession } from './use-adventure-session';
import { useTurnSubmission } from './use-turn-submission';

type ContinuityView = 'idle' | 'warning' | 'viewing';

export function AdventurePage({
  initialSessionId,
  prefillMove,
}: {
  initialSessionId: string | null;
  prefillMove: MoveDraft | null;
}) {
  const queryClient = useQueryClient();
  const adventure = useAdventureSession(prefillMove?.sessionId ?? initialSessionId ?? null);
  const { selectedId, session, detailQuery, narrativeQuery, profiles, campaigns, activeProfileId } =
    adventure;
  const { drafts, updateDraft, ensureDraft, clearDraft } = useAdventureDrafts(prefillMove);
  const [composerCollapsed, setComposerCollapsed] = useState(false);
  const [composerSessionId, setComposerSessionId] = useState(selectedId);
  if (composerSessionId !== selectedId) {
    setComposerSessionId(selectedId);
    setComposerCollapsed(false);
  }

  const handleTurnSettled = useCallback(
    (sessionId: string, attempt: TurnAttempt) => {
      clearDraft(sessionId);
      invalidateSessionQueries(queryClient, sessionId);
      if (sessionId === selectedId && attempt.status === 'completed') {
        setComposerCollapsed(true);
      }
    },
    [clearDraft, queryClient, selectedId],
  );
  const submission = useTurnSubmission({ onTurnSettled: handleTurnSettled });
  const resetSubmission = submission.reset;

  // 切换存档时丢弃上一个存档的回合尝试与失败面板状态。
  useEffect(() => {
    resetSubmission();
  }, [resetSubmission, selectedId]);

  // 叙事就绪后补齐该存档的草稿（沿用旧版：控件取本地设置，缺省回落到上一轮输入）。
  const narrative = narrativeQuery.data;
  useEffect(() => {
    if (!selectedId || !narrative) return;
    const latestInput = narrative.turn?.playerAction;
    ensureDraft(selectedId, {
      text: '',
      inputMode: latestInput?.inputMode ?? 'action',
      ...loadNarrativeControls(selectedId, {
        freedom: latestInput?.freedom ?? 50,
        detail: latestInput?.detail ?? 50,
      }),
    });
  }, [selectedId, narrative, ensureDraft]);

  const [showNew, setShowNew] = useState(false);
  const [showRename, setShowRename] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [continuityView, setContinuityView] = useState<ContinuityView>('idle');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 尝试切换（重试/重启/新提交）时关闭诊断与剧透草稿弹窗（渲染期状态调整模式）。
  const attemptId = submission.attempt?.id ?? null;
  const [resetOnAttempt, setResetOnAttempt] = useState(attemptId);
  if (resetOnAttempt !== attemptId) {
    setResetOnAttempt(attemptId);
    setDiagnosticsOpen(false);
    setContinuityView('idle');
  }

  const diagnosticsQuery = useAttemptDiagnosticsQuery(selectedId, attemptId, diagnosticsOpen);
  const recoveryQuery = useAttemptRecoveryQuery(
    selectedId,
    submission.failedAttempt?.id ?? null,
    Boolean(submission.failedAttempt),
  );
  const continuityQuery = useContinuityDraftQuery(
    selectedId,
    submission.failedAttempt?.id ?? null,
    continuityView === 'viewing',
  );

  const undoMutation = useUndoSessionMutation();
  const restartableAttempt = submission.restartableAttempt;
  const undoAvailability = useMemo(
    () =>
      restartableAttempt
        ? {
            available: true,
            kind: 'failed_attempt' as const,
            resultId: restartableAttempt.id,
            targetSequence: restartableAttempt.expectedRevision,
            reason: null,
          }
        : (narrative?.undoAvailability ?? NO_UNDO_AVAILABILITY),
    [restartableAttempt, narrative],
  );

  const undoLatest = useCallback(
    async (kind: 'formal_turn' | 'failed_attempt') => {
      if (!selectedId || !session) return;
      const resultId = undoAvailability.resultId;
      if (!undoAvailability.available || !resultId) return;
      const warning =
        kind === 'failed_attempt'
          ? '确定放弃本次失败尝试吗？\n\n输入、报错详情和全部模型诊断将被永久删除。'
          : `确定撤销第 ${session.revision} 回合吗？\n\n本回合及其产生的状态、记忆、电报、档案进度、通知和未发送草稿都会永久删除。撤销操作不能重做。`;
      if (!window.confirm(warning)) return;
      try {
        await undoMutation.mutateAsync({
          sessionId: selectedId,
          expectedRevision: session.revision,
          resultType: kind,
          resultId,
        });
        submission.reset();
        clearDraft(selectedId);
        toast.success(kind === 'failed_attempt' ? '失败尝试已经永久放弃。' : '已恢复到上一回合。');
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [clearDraft, selectedId, session, submission, undoAvailability, undoMutation],
  );

  const draft = selectedId
    ? (drafts[selectedId] ?? DEFAULT_ADVENTURE_DRAFT)
    : DEFAULT_ADVENTURE_DRAFT;
  const turn = narrative?.turn ?? null;
  const submitCurrent = useCallback(() => {
    if (!selectedId || !draft.text.trim() || submission.attempt) return;
    void submission.submitAction(selectedId, {
      text: draft.text.trim(),
      inputMode: draft.inputMode,
      freedom: draft.freedom,
      detail: draft.detail,
    });
  }, [draft, selectedId, submission]);

  const editFailedAttempt = useCallback(() => {
    const target = submission.restartableAttempt;
    if (!target || !selectedId) return;
    updateDraft(selectedId, {
      text: target.playerText,
      inputMode: target.inputMode,
      freedom: target.freedom,
      detail: target.detail,
    });
    submission.setEditingFailedAttempt(true);
    toast('现在可以修改输入文本、模式、自由度和细节度；确认后重新开始本回合。');
  }, [selectedId, submission, updateDraft]);

  const restartCurrent = useCallback(() => {
    if (!selectedId || !draft.text.trim()) return;
    void submission.restartFailedAttempt({
      text: draft.text.trim(),
      inputMode: draft.inputMode,
      freedom: draft.freedom,
      detail: draft.detail,
    });
  }, [draft, selectedId, submission]);

  const regenerateLatest = useCallback(() => {
    if (!selectedId || submission.attempt || !turn) return;
    void submission.regenerateLatest(selectedId, turn.turnId, {
      text: draft.text.trim() || turn.playerAction.text,
      inputMode: draft.inputMode,
      freedom: draft.freedom,
      detail: draft.detail,
    });
  }, [draft, selectedId, submission, turn]);

  const sessions = adventure.sessionsQuery.data?.sessions ?? [];

  return (
    <div className="mx-auto flex min-w-0 max-w-6xl flex-col gap-6 lg:-mx-8 lg:-my-8 lg:h-[calc(100dvh-3.5rem)] lg:max-w-none lg:gap-0 lg:overflow-hidden">
      <section className="flex flex-wrap items-end justify-between gap-4 lg:hidden">
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            PLAYABLE MVP
          </p>
          <h1 className="font-serif-cn text-3xl font-bold text-ink">冒险存档</h1>
          <p className="mt-2 text-sm text-muted">以世界包定义的主角身份，开始你的第一段冒险。</p>
        </div>
        {selectedId && (
          <div className="flex gap-2">
            <Button onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> 导入
            </Button>
            <Button variant="primary" onClick={() => setShowNew(true)}>
              <Plus size={16} /> 新建存档
            </Button>
          </div>
        )}
      </section>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void adventure.importSaveFile(file);
          event.target.value = '';
        }}
      />

      <div className="adventure-workbench-grid grid min-h-0 flex-1 items-stretch gap-4 overflow-hidden lg:flex lg:flex-col">
        <SessionSwitcher
          isPending={adventure.sessionsQuery.isPending}
          loadError={
            adventure.sessionsQuery.isError ? errorMessage(adventure.sessionsQuery.error) : null
          }
          sessions={sessions}
          selectedId={selectedId}
          onSelect={adventure.selectSession}
          className={
            selectedId ? 'adventure-save-list' : 'adventure-save-list adventure-save-list-empty'
          }
        />

        <section
          aria-label="冒险游玩面板"
          className="min-h-0 min-w-0 lg:flex lg:flex-col lg:overflow-hidden"
        >
          {!selectedId && (
            <div className="panel flex min-h-[24rem] flex-col items-center justify-center gap-3 text-muted">
              <Play size={30} className="text-gold/70" aria-hidden="true" />
              <h2 className="font-serif-cn text-lg text-ink">选择或新建一个存档</h2>
              <div className="mt-2 flex gap-2">
                <Button onClick={() => fileRef.current?.click()}>
                  <Upload size={16} /> 导入
                </Button>
                <Button variant="primary" onClick={() => setShowNew(true)}>
                  <Plus size={16} /> 新建存档
                </Button>
              </div>
            </div>
          )}
          {selectedId && detailQuery.isError && (
            <ErrorPanel message="存档载入失败">{errorMessage(detailQuery.error)}</ErrorPanel>
          )}
          {selectedId && !session && !detailQuery.isError && (
            <div className="panel flex min-h-[24rem] flex-col items-center justify-center gap-4 text-muted">
              <p>正在载入故事……</p>
              <div className="w-full max-w-xl space-y-3 px-6">
                <Skeleton className="h-8 w-2/5" />
                <Skeleton className="h-24" />
                <Skeleton className="h-40" />
              </div>
            </div>
          )}
          {session && (
            <>
              <SceneHeader
                session={session}
                toolsDisabled={Boolean(submission.attempt)}
                onRename={() => {
                  setRenameTitle(session.title);
                  setShowRename(true);
                }}
                onDuplicate={() => void adventure.duplicateCurrent()}
                onExport={() => void adventure.exportCurrent()}
                onDelete={() => void adventure.deleteCurrent()}
                sessions={sessions}
                selectedSessionId={selectedId}
                onSelectSession={adventure.selectSession}
                modelProfileId={session.modelProfileId}
                profiles={profiles}
                onProfileChange={(profileId) => void adventure.changeSelectedProfile(profileId)}
                onOpenInspector={() => setInspectorOpen(true)}
                tools={{
                  onNew: () => setShowNew(true),
                  onImport: () => fileRef.current?.click(),
                }}
              />

              <div className="adventure-reader-grid grid min-h-0 lg:flex lg:flex-1 lg:flex-col">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
                  <TurnNarrative
                    turn={turn}
                    correspondenceEvents={narrative?.correspondenceEvents ?? []}
                    processing={
                      submission.busy
                        ? {
                            status: submission.attempt?.status ?? 'received',
                            stageLabel: submission.attempt?.stageLabel ?? '正在提交本回合……',
                            executionStartedAt: submission.attempt?.executionStartedAt ?? null,
                            executionDeadlineAt: submission.attempt?.executionDeadlineAt ?? null,
                            activeNodeId: submission.attempt?.activeNodeId ?? null,
                            activeRole: submission.attempt?.activeRole ?? null,
                          }
                        : null
                    }
                    canUndoTurn={
                      Boolean(turn) &&
                      undoAvailability.available &&
                      undoAvailability.kind === 'formal_turn' &&
                      undoAvailability.resultId === turn?.turnId
                    }
                    onUndoTurn={() => void undoLatest('formal_turn')}
                    onCancel={() => void submission.cancelActive()}
                    onExtend={() => void submission.extendActive()}
                  />
                  {session.status === 'setup_required' ? (
                    <div className="panel p-4 text-sm text-gold">
                      这个导入存档需要先绑定本机模型方案。
                    </div>
                  ) : (
                    <div
                      className={`adventure-composer shrink-0 border-t border-line bg-panel/70 ${
                        composerCollapsed ? 'adventure-composer-collapsed px-3 py-1' : 'px-3 py-3'
                      }`}
                    >
                      {composerCollapsed ? (
                        <div className="flex h-full items-center justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="展开输入栏"
                            aria-label="展开输入栏"
                            onClick={() => setComposerCollapsed(false)}
                          >
                            <PanelBottomOpen size={16} />
                          </Button>
                        </div>
                      ) : (
                        <PlayerInput
                          draft={draft}
                          onDraftChange={(patch) => {
                            if (selectedId) updateDraft(selectedId, patch);
                          }}
                          locked={submission.composerLocked}
                          attemptPresent={Boolean(submission.attempt)}
                          hasTurns={Boolean(turn)}
                          restartable={Boolean(submission.restartableAttempt)}
                          failed={Boolean(submission.failedAttempt)}
                          editingRestart={submission.editingFailedAttempt}
                          clarification={Boolean(submission.clarificationAttempt)}
                          failurePanel={
                            <TurnFailurePanel
                              failedAttempt={submission.failedAttempt}
                              clarificationAttempt={submission.clarificationAttempt}
                              onOpenDiagnostics={() => setDiagnosticsOpen(true)}
                              recovery={recoveryQuery.data ?? null}
                              onResume={(strategy, failureId) =>
                                void submission.resumeFromCheckpoint(strategy, failureId)
                              }
                              onShowContinuityDraft={() => setContinuityView('warning')}
                              onAbandonFailure={() => void undoLatest('failed_attempt')}
                            />
                          }
                          onSubmit={submitCurrent}
                          onEnterEditRestart={editFailedAttempt}
                          onRestart={restartCurrent}
                          onSafeRetry={() => void submission.retrySafety()}
                          onRegenerate={regenerateLatest}
                          onCollapse={() => setComposerCollapsed(true)}
                        />
                      )}
                    </div>
                  )}
                </div>

                <SessionStateRail state={session.state} className="adventure-inline-inspector" />
              </div>
              <div className="hidden shrink-0 justify-end pt-2 lg:flex xl:hidden">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setInspectorOpen(true)}
                >
                  <PanelRightOpen size={15} /> 查看状态检查器
                </Button>
              </div>
            </>
          )}
        </section>
      </div>

      {inspectorOpen && session && (
        <>
          <button
            type="button"
            aria-label="关闭状态检查器"
            className="fixed inset-0 top-14 z-30 bg-black/45"
            onClick={() => setInspectorOpen(false)}
          />
          <SessionStateRail
            state={session.state}
            onClose={() => setInspectorOpen(false)}
            className="fixed right-0 top-14 z-40 flex h-[calc(100dvh-3.5rem)] w-[min(20rem,90vw)]"
          />
        </>
      )}

      {diagnosticsOpen && submission.attempt && (
        <DiagnosticsDialog query={diagnosticsQuery} onClose={() => setDiagnosticsOpen(false)} />
      )}
      {continuityView === 'warning' && (
        <ContinuityDraftWarningDialog
          onCancel={() => setContinuityView('idle')}
          onContinue={() => setContinuityView('viewing')}
        />
      )}
      {continuityView === 'viewing' && submission.failedAttempt && (
        <BlockedContinuityDraftDialog
          query={continuityQuery}
          onClose={() => setContinuityView('idle')}
        />
      )}
      {showNew && (
        <NewSessionDialog
          campaigns={campaigns}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onCancel={() => setShowNew(false)}
          onCreate={adventure.createSession}
        />
      )}
      {showRename && (
        <RenameSessionDialog
          initialTitle={renameTitle}
          onCancel={() => setShowRename(false)}
          onRename={adventure.renameSession}
        />
      )}
    </div>
  );
}

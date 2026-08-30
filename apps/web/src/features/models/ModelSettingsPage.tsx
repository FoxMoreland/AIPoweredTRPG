import { MODEL_TASK_ROLES } from '@aipowered-trpg/domain';
import { LoaderCircle, Save, ShieldCheck } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { ErrorPanel, Input, Label, Skeleton } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import { ConsentPanel } from './ConsentPanel';
import { ProfileToolbar } from './ProfileToolbar';
import { RoleConfigCard } from './RoleConfigCard';
import { SimulationPanel } from './SimulationPanel';
import { TestDetailDialog } from './TestDetailDialog';
import { useModelSettings } from './use-model-settings';

export function ModelSettingsPage() {
  const state = useModelSettings();
  const { form } = state;

  if (state.profilesQuery.isPending) {
    return (
      <div className="mx-auto max-w-6xl space-y-6" aria-live="polite">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (state.profilesQuery.isError) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorPanel message="无法加载模型方案列表。">
          <p className="mt-1 text-xs opacity-80">{errorMessage(state.profilesQuery.error)}</p>
          <div className="mt-3">
            <Button size="sm" onClick={() => void state.profilesQuery.refetch()}>
              重试
            </Button>
          </div>
        </ErrorPanel>
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6" aria-labelledby="model-settings-title">
      <div className="grid items-center gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            MODEL ORCHESTRATION
          </p>
          <h1 id="model-settings-title" className="font-serif-cn text-3xl font-bold text-ink">
            多模型方案
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            为每个任务职责独立选择 OpenAI Chat Completions 或 Claude Messages
            兼容接口，并把完整组合保存为可切换方案。
          </p>
        </div>
        <div className="panel flex items-start gap-3 p-4">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-gold" />
          <div className="text-[13px] leading-relaxed text-muted">
            API Key 不会回传浏览器
            <br />
            <small className="text-xs text-dim">方案在本机 apps/server/.data/ 加密保存</small>
          </div>
        </div>
      </div>

      <ProfileToolbar
        profileId={form.profileId}
        profiles={state.profiles}
        switching={state.switching}
        duplicating={state.duplicatePending}
        deleting={state.deletePending}
        onSelect={state.selectProfile}
        onNew={state.handleNewProfile}
        onDuplicate={state.duplicateProfile}
        onDelete={state.deleteProfile}
      />

      {state.environmentFallback && !state.activeProfileId && (
        <div className="panel border-gold/30 p-3 text-[13px] leading-relaxed text-gold/90">
          当前使用 `.env` 中的单模型兼容配置；启用方案后将由方案接管全部职责。
        </div>
      )}
      {form.profileId && form.hasDirtyRoles && (
        <div className="panel border-gold/30 p-3 text-[13px] leading-relaxed text-gold/90">
          部分模型参数已经修改；可以在对应职责内单独保存，也可以在页面底部保存整套方案。
        </div>
      )}

      <ConsentPanel
        status={state.consentQuery.data}
        pending={state.consentPending}
        onConfirm={state.confirmConsent}
      />

      {state.detailError && (
        <ErrorPanel message="无法加载该方案详情。">
          <p className="mt-1 text-xs opacity-80">{errorMessage(state.detailQuery.error)}</p>
          <div className="mt-3">
            <Button size="sm" onClick={() => void state.detailQuery.refetch()}>
              重试
            </Button>
          </div>
        </ErrorPanel>
      )}

      <form onSubmit={state.submitProfile} className="space-y-6">
        <div className="panel grid gap-4 p-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">方案名称</Label>
            <Input
              id="profile-name"
              required
              maxLength={100}
              value={form.name}
              onChange={(event) => form.setName(event.target.value)}
              placeholder="例如：日常经济方案"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-description">说明（可选）</Label>
            <Input
              id="profile-description"
              maxLength={500}
              value={form.description}
              onChange={(event) => form.setDescription(event.target.value)}
              placeholder="记录用途、预算或服务商"
            />
          </div>
        </div>

        {state.detailLoading ? (
          <div className="grid gap-3" aria-live="polite">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : (
          <div className="grid gap-3">
            {MODEL_TASK_ROLES.map((role) => (
              <RoleConfigCard
                key={role}
                role={role}
                config={form.roles[role]}
                profileId={form.profileId}
                defaultOpen={role === 'narrative'}
                dirty={form.dirtyRoles[role] ?? false}
                testState={state.roleTests[role] ?? 'idle'}
                formBusy={state.formBusy}
                simulationRunning={state.simulatePending}
                onUpdateField={form.updateRoleField}
                onUpdateProvider={form.updateProvider}
                onResetRoleTest={state.resetRoleTest}
                onCopyNonSecret={state.copyNonSecret}
                onRoleSaved={state.handleRoleSaved}
                onRoleTestStart={state.handleRoleTestStart}
                onRoleTested={state.handleRoleTested}
                onRoleTestFailed={state.handleRoleTestFailed}
              />
            ))}
          </div>
        )}

        <SimulationPanel
          hasProfile={Boolean(form.profileId)}
          hasDirtyRoles={form.hasDirtyRoles}
          savingProfile={state.savePending}
          running={state.simulatePending}
          result={state.simulationResult}
          stale={state.simulationStale}
          onRun={state.simulateProfile}
          onOpenStep={state.openSimulationStep}
        />

        <div className="panel flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <span className="text-[13px] text-muted">
            {form.profileId === state.activeProfileId && form.profileId
              ? '此方案当前已启用'
              : '保存后将立即启用该方案'}
          </span>
          <Button type="submit" variant="primary" disabled={state.savePending}>
            {state.savePending ? (
              <LoaderCircle className="animate-spin" size={16} />
            ) : (
              <Save size={16} />
            )}
            {state.savePending ? '正在保存……' : '一键保存并启用'}
          </Button>
        </div>
      </form>

      {state.testDialog && (
        <TestDetailDialog
          state={state.testDialog}
          simulationTestedAt={state.simulationTestedAt}
          onClose={state.closeTestDialog}
        />
      )}
    </section>
  );
}

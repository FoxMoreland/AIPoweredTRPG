import { ArchiveMaintenanceResponseSchema } from '@aipowered-trpg/domain';
import { useMutation } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  Bot,
  Check,
  CircleAlert,
  Database,
  Feather,
  HardDrive,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import { useHealthQuery } from '../../api/queries';
import type { Page } from '../../stores/ui-store';
import { Button } from '../../components/ui/button';
import { Badge, Skeleton } from '../../components/ui/primitives';
import { errorMessage, requestJson } from '../../lib/api';
import { cn } from '../../lib/utils';

const pipeline = [
  { step: '01', title: '理解行动', copy: '将玩家的自然语言拆解为可验证的意图。' },
  { step: '02', title: '判定规则', copy: '由程序检查世界规则、条件与叙事边界。' },
  { step: '03', title: '更新事实', copy: '用事务保存人物、物品、时间、待办与剧情状态。' },
  { step: '04', title: '生成叙事', copy: '只把必要上下文交给模型，生成连贯的故事回应。' },
];

export function OverviewPage({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const health = useHealthQuery({ refetchInterval: 30_000 });

  const rebuildArchives = useMutation({
    mutationFn: () =>
      requestJson('/api/v1/maintenance/archives/reconcile', ArchiveMaintenanceResponseSchema, {
        method: 'POST',
      }),
    onSuccess: (result) =>
      toast.success(
        result.status === 'ready' ? '归档已重新构建。' : '仍有归档失败，请查看本机日志。',
      ),
    onError: (error) => toast.error('重建归档失败', { description: errorMessage(error) }),
    onSettled: () => void health.refetch(),
  });

  const data = health.data;
  const databaseReady = Boolean(data);
  const aiConfigured = data?.ai.status === 'configured';
  const archiveDegraded = data?.archives.status === 'degraded';

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <section className="grid items-center gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <p className="mb-3 text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            FOUNDATION READY
          </p>
          <h1 className="font-serif-cn text-4xl leading-tight font-bold text-ink md:text-5xl">
            故事尚未开始，
            <br />
            <em className="text-gold">基础已经就绪。</em>
          </h1>
          <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted">
            自由行动属于玩家，确定事实交给程序，叙事表达交给
            AI。这里是世界资料、游戏状态、分层记忆与长期冒险的共同起点。
          </p>
          <div className="mt-6 flex gap-3">
            <Button variant="primary" size="lg" onClick={() => onNavigate('adventure')}>
              <Feather size={16} /> 进入冒险
            </Button>
            <Button size="lg" onClick={() => onNavigate('map')}>
              查看地图
            </Button>
          </div>
        </div>
        <div className="hidden justify-center lg:flex" aria-hidden="true">
          <motion.div
            className="flex h-44 w-44 items-center justify-center rounded-full border border-gold/25 shadow-[0_0_80px_rgba(199,169,107,0.15)]"
            animate={{ rotate: 360 }}
            transition={{ duration: 90, repeat: Infinity, ease: 'linear' }}
          >
            <Feather size={52} strokeWidth={1.1} className="text-gold/70" />
          </motion.div>
        </div>
      </section>

      <section aria-labelledby="status-title" className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">SYSTEM STATUS</p>
            <h2 id="status-title" className="font-serif-cn text-xl font-semibold text-ink">
              工程状态
            </h2>
          </div>
          <HealthBadge state={health} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {health.isPending && (
            <>
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </>
          )}
          {health.isError && (
            <StatusCard
              icon={HardDrive}
              label="本机服务"
              value="连接失败"
              detail={errorMessage(health.error)}
              state="error"
            />
          )}
          {data && (
            <>
              <StatusCard
                icon={HardDrive}
                label="本机服务"
                value="已连接"
                detail="仅监听本机回环地址"
                state="ready"
              />
              <StatusCard
                icon={Database}
                label="SQLite 数据库"
                value="迁移完成"
                detail={`${data.database.migrationCount} 个版本化迁移已应用`}
                state="ready"
              />
              <StatusCard
                icon={Bot}
                label="多模型编排"
                value={aiConfigured ? (data.ai.activeProfileName ?? '环境变量后备') : '尚未配置'}
                detail={
                  aiConfigured
                    ? data.ai.source === 'profile'
                      ? `${data.ai.configuredRoleCount}/${data.ai.totalRoleCount} 个职责已配置 · 叙事模型 ${data.ai.model}`
                      : `${data.ai.model} · 单模型兼容配置`
                    : '可在模型设置中保存多套独立配置方案'
                }
                state={aiConfigured ? 'ready' : 'neutral'}
              />
              <StatusCard
                icon={HardDrive}
                label="本机数据目录"
                value={data.storage.alternateDataRootDetected ? '发现备用数据' : '目录唯一'}
                detail={
                  data.storage.alternateDataRootDetected
                    ? '继续使用 apps/server/.data；备用数据未被移动或覆盖'
                    : '默认使用 apps/server/.data'
                }
                state={data.storage.alternateDataRootDetected ? 'neutral' : 'ready'}
              />
              <StatusCard
                icon={ScrollText}
                label="Markdown 归档"
                value={archiveDegraded ? '需要重建' : '状态正常'}
                detail="故事、人物和地点文件均可由 SQLite 重新生成"
                state={archiveDegraded ? 'error' : 'ready'}
              />
            </>
          )}
        </div>
        {databaseReady && (
          <div className="flex justify-end">
            <Button disabled={rebuildArchives.isPending} onClick={() => rebuildArchives.mutate()}>
              {rebuildArchives.isPending ? '正在重建归档…' : '重新构建归档'}
            </Button>
          </div>
        )}
      </section>

      <section aria-labelledby="pipeline-title" className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">TURN PIPELINE</p>
          <h2 id="pipeline-title" className="font-serif-cn text-xl font-semibold text-ink">
            一个回合如何发生
          </h2>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {pipeline.map((item) => (
            <li key={item.step} className="panel p-4">
              <span className="font-serif-cn text-2xl font-bold text-gold/50">{item.step}</span>
              <h3 className="mt-2 font-serif-cn font-semibold text-ink">{item.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{item.copy}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-5 text-xs text-dim">
        <span className="flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-green" /> 数据本地持久化
        </span>
        <span>只有主动生成回合时，必要上下文才会发送到配置的模型端点。</span>
      </footer>
    </div>
  );
}

function HealthBadge({ state }: { state: ReturnType<typeof useHealthQuery> }) {
  if (state.isError)
    return (
      <Badge tone="red">
        <CircleAlert size={13} /> 需要检查
      </Badge>
    );
  if (state.isSuccess)
    return (
      <Badge tone="green">
        <Check size={13} /> 核心服务正常
      </Badge>
    );
  return <Badge>正在检查</Badge>;
}

function StatusCard({
  icon: Icon,
  label,
  value,
  detail,
  state,
}: {
  icon: typeof HardDrive;
  label: string;
  value: string;
  detail: string;
  state: 'ready' | 'neutral' | 'error';
}) {
  const stateColor = {
    ready: 'bg-green/80',
    neutral: 'bg-dim',
    error: 'bg-red',
  }[state];
  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="panel flex items-start gap-3 p-4"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-panel-strong text-gold">
        <Icon size={19} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="text-[11px] tracking-wide text-dim">{label}</span>
        <strong className="block text-[15px] font-semibold text-ink">{value}</strong>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{detail}</p>
      </div>
      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', stateColor)} aria-label={value} />
    </motion.article>
  );
}

import type { PlotTaskListResponse } from '@aipowered-trpg/domain';

export function PlotTaskList({ data }: { data: PlotTaskListResponse | undefined }) {
  if (!data || (!data.active && data.completed.length === 0))
    return <div className="panel p-10 text-center text-muted">当前没有可显示的主线任务。</div>;
  return (
    <div className="space-y-4">
      {data.active && (
        <section className="panel border-gold/40 p-6">
          <p className="text-xs uppercase tracking-[0.18em] text-gold">当前主线</p>
          <h2 className="mt-2 font-serif-cn text-2xl text-ink">{data.active.title}</h2>
          <p className="mt-3 text-sm leading-7 text-muted">{data.active.objective}</p>
        </section>
      )}
      {data.completed.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-serif-cn text-lg text-ink">已完成任务</h2>
          {data.completed.map((task) => (
            <details key={task.id} className="panel p-4">
              <summary className="cursor-pointer font-medium text-ink">{task.title}</summary>
              <p className="mt-3 text-sm leading-7 text-muted">
                {task.completionSummary ?? task.summary}
              </p>
              {task.completedTurn !== null && (
                <p className="mt-2 text-xs text-dim">完成于第 {task.completedTurn} 回合</p>
              )}
            </details>
          ))}
        </section>
      )}
    </div>
  );
}

import type { PlayerCharacterDossier } from '@aipowered-trpg/domain';
import { FileLock2 } from 'lucide-react';

import { Skeleton } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';

export function DossierSheetSkeleton() {
  return (
    <div className="panel space-y-5 p-6" aria-live="polite">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
      <Skeleton className="h-36" />
      <Skeleton className="h-24" />
    </div>
  );
}

/** 单个角色的完整档案：分区（未解锁显示提示）、已知关系、相关事件与态度卡。 */
export function DossierSheet({ dossier }: { dossier: PlayerCharacterDossier }) {
  return (
    <article className="panel space-y-6 p-6">
      <header className="border-b border-line pb-4">
        <p className="text-[11px] tracking-[0.2em] text-dim">人物编号 · {dossier.characterId}</p>
        <h2 className="mt-1 font-serif-cn text-2xl font-bold text-ink">{dossier.displayName}</h2>
      </header>

      <div className="space-y-4">
        {dossier.sections.map((section) => (
          <section
            key={section.id}
            aria-label={section.title}
            className={cn(
              'rounded-lg border p-4',
              section.unlocked
                ? 'border-line bg-panel-strong/40'
                : 'border-dashed border-line/80 opacity-80',
            )}
          >
            <h3 className="flex items-center gap-1.5 font-serif-cn font-semibold text-ink">
              {!section.unlocked && <FileLock2 size={16} className="shrink-0 text-dim" />}
              {section.title}
            </h3>
            {section.unlocked ? (
              <div className="narrative mt-2 text-sm whitespace-pre-wrap text-muted">
                {section.content}
              </div>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-dim">{section.hint}</p>
            )}
          </section>
        ))}

        {dossier.knownRelationships.length > 0 && (
          <section className="rounded-lg border border-line bg-panel-strong/40 p-4">
            <h3 className="font-serif-cn font-semibold text-ink">已知人物关系</h3>
            <ul className="mt-2 space-y-1 text-sm leading-relaxed text-muted">
              {dossier.knownRelationships.map((relation) => (
                <li key={relation.id}>
                  {relation.otherDisplayName}：{relation.label || relation.kind}
                </li>
              ))}
            </ul>
          </section>
        )}

        {dossier.relatedEvents.length > 0 && (
          <section className="rounded-lg border border-line bg-panel-strong/40 p-4">
            <h3 className="font-serif-cn font-semibold text-ink">相关人物事件</h3>
            <ul className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-muted">
              {dossier.relatedEvents.map((event) => (
                <li key={event.id}>
                  第 {event.turnSequence} 回合：{event.summary}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="attitude-card rounded-lg bg-panel-strong p-4 text-ink">
        <strong className="font-serif-cn text-sm font-semibold text-ink">
          对主角的当前态度：{dossier.attitude?.band ?? '尚未形成明确印象'}
        </strong>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          {dossier.attitude?.summary ?? '还需要更多有效互动。'}
        </p>
        {(dossier.attitude?.recentImpressions.length ?? 0) > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-dim">
            {dossier.attitude?.recentImpressions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </footer>
    </article>
  );
}

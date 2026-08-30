import type {
  ModelProfileSummary,
  PlayerSessionState,
  SessionSummary,
} from '@aipowered-trpg/domain';
import { Copy, Download, PanelRightOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Select } from '../../components/ui/primitives';

/** 场景头部：世界时间、当前位置与存档工具（重命名/分支/导出/删除）。 */
export function SceneHeader({
  session,
  toolsDisabled,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
  sessions,
  selectedSessionId,
  onSelectSession,
  modelProfileId,
  profiles,
  onProfileChange,
  onOpenInspector,
  tools,
}: {
  session: PlayerSessionState;
  toolsDisabled: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
  sessions?: SessionSummary[];
  selectedSessionId?: string | null;
  onSelectSession?: (sessionId: string) => void;
  modelProfileId?: string | null;
  profiles?: ModelProfileSummary[];
  onProfileChange?: (profileId: string) => void;
  onOpenInspector?: () => void;
  tools?: { onNew?: () => void; onImport?: () => void };
}) {
  return (
    <header className="panel mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3 p-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-dim">
          <span>{session.state.worldTime.display}</span>
          <span aria-hidden="true">·</span>
          <span>{session.state.locationName}</span>
          <span className="rounded-full border border-green/35 bg-green/10 px-2 py-0.5 text-[10px] text-green">
            自由探索
          </span>
        </div>
        <h2 className="mt-1 truncate font-serif-cn text-lg font-semibold text-ink">
          {session.state.locationName}
        </h2>
        <span className="block max-w-[18rem] truncate text-xs text-muted">
          存档 · {session.title}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {tools?.onImport && (
          <Button
            variant="ghost"
            size="icon"
            title="导入本机存档"
            aria-label="导入本机存档"
            onClick={tools.onImport}
          >
            <Upload size={16} />
          </Button>
        )}
        {tools?.onNew && (
          <Button
            variant="ghost"
            size="icon"
            title="新建冒险存档"
            aria-label="新建冒险存档"
            onClick={tools.onNew}
          >
            <Plus size={16} />
          </Button>
        )}
        {sessions && onSelectSession && (
          <Select
            aria-label="选择冒险存档"
            value={selectedSessionId ?? ''}
            onChange={(event) => onSelectSession(event.target.value)}
            className="hidden w-[min(13rem,42vw)] lg:block"
          >
            {sessions.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                存档：{candidate.title}
              </option>
            ))}
          </Select>
        )}
        {profiles && onProfileChange && (
          <Select
            aria-label="存档模型方案"
            value={modelProfileId ?? ''}
            disabled={toolsDisabled}
            onChange={(event) => onProfileChange(event.target.value)}
            className="w-[min(12rem,38vw)]"
          >
            <option value="">选择模型方案</option>
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </Select>
        )}
        {onOpenInspector && (
          <Button
            variant="ghost"
            size="icon"
            title="打开状态检查器"
            aria-label="打开状态检查器"
            className="inspector-trigger"
            onClick={onOpenInspector}
          >
            <PanelRightOpen size={16} />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          title="重命名存档"
          aria-label="重命名存档"
          onClick={onRename}
        >
          <Pencil size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="复制当前位置为分支存档"
          aria-label="复制当前位置为分支存档"
          onClick={onDuplicate}
        >
          <Copy size={16} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="导出本机存档"
          aria-label="导出本机存档"
          onClick={onExport}
        >
          <Download size={16} />
        </Button>
        <Button
          variant="danger"
          size="icon"
          title="删除本机存档"
          aria-label="删除本机存档"
          disabled={toolsDisabled}
          onClick={onDelete}
        >
          <Trash2 size={16} />
        </Button>
      </div>
    </header>
  );
}

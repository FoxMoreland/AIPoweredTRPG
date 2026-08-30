import type { SessionSummary } from '@aipowered-trpg/domain';
import { Download, Search } from 'lucide-react';
import type { FormEvent } from 'react';

import { Button } from '../../components/ui/button';
import { Input, Label, Select } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';
import { memoryTabs, type MemorySectionId } from './memory-tabs';

interface MemoryControlsProps {
  sessions: SessionSummary[];
  sessionId: string;
  onSessionChange: (value: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  showExport: boolean;
}

export function MemoryControls({
  sessions,
  sessionId,
  onSessionChange,
  search,
  onSearchChange,
  onSubmit,
  showExport,
}: MemoryControlsProps) {
  if (sessions.length === 0) return null;
  return (
    <div className="panel flex flex-wrap items-end gap-3 p-4">
      <Label className="flex w-56 flex-col gap-1.5">
        <span>冒险存档</span>
        <Select value={sessionId} onChange={(event) => onSessionChange(event.target.value)}>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.title}
            </option>
          ))}
        </Select>
      </Label>
      <form className="flex flex-1 flex-wrap items-end gap-2" onSubmit={onSubmit}>
        <div className="relative min-w-48 flex-1">
          <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-dim" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={showExport ? '搜索历史剧情' : '搜索记忆'}
            className="pl-9"
            aria-label="搜索"
          />
        </div>
        <Button type="submit">筛选</Button>
        {showExport && sessionId && (
          <Button asChild>
            <a href={`/api/v1/sessions/${encodeURIComponent(sessionId)}/story-history/export`}>
              <Download size={15} /> 合并下载
            </a>
          </Button>
        )}
      </form>
    </div>
  );
}

interface MemoryTabsProps {
  section: MemorySectionId;
  onChange: (section: MemorySectionId) => void;
}

export function MemoryTabs({ section, onChange }: MemoryTabsProps) {
  return (
    <div role="tablist" aria-label="记忆分类" className="flex flex-wrap gap-1 border-b border-line">
      {memoryTabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={section === tab.id}
          aria-label={tab.id === 'pending' ? '待完成事项' : tab.label}
          onClick={() => onChange(tab.id)}
          className={cn(
            'h-10 px-4 text-sm transition-colors',
            section === tab.id
              ? '-mb-px border-b-2 border-gold font-medium text-gold'
              : 'text-muted hover:text-ink',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

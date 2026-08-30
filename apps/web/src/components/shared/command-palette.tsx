import {
  Brain,
  ContactRound,
  Feather,
  MapPinned,
  RadioTower,
  ScrollText,
  Settings2,
} from 'lucide-react';
import { useMemo } from 'react';

import { useHealthQuery, useSessionsQuery } from '../../api/queries';
import { useUiStore, type Page } from '../../stores/ui-store';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../ui/command';

export function CommandPalette() {
  const { commandOpen, setCommandOpen, setPage, openAdventure } = useUiStore();
  const { data: sessionData } = useSessionsQuery();
  const { data: health } = useHealthQuery();
  const communicationLabel = health?.world.presentation.communicationLabel ?? '通信';

  const pages = useMemo(
    () =>
      [
        { id: 'overview', label: '工程概览', icon: ScrollText },
        { id: 'adventure', label: '冒险存档', icon: Feather },
        { id: 'map', label: '地图', icon: MapPinned },
        { id: 'memory', label: '分层记忆', icon: Brain },
        { id: 'dossiers', label: '角色档案', icon: ContactRound },
        { id: 'telex', label: `角色${communicationLabel}`, icon: RadioTower },
        { id: 'models', label: '模型设置', icon: Settings2 },
      ] satisfies Array<{ id: Page; label: string; icon: typeof ScrollText }>,
    [communicationLabel],
  );

  const sessions = sessionData?.sessions ?? [];

  return (
    <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
      <CommandInput placeholder="搜索页面、存档或操作…" autoFocus />
      <CommandList>
        <CommandEmpty>没有匹配的命令</CommandEmpty>
        <CommandGroup heading="页面导航">
          {pages.map(({ id, label, icon: Icon }) => (
            <CommandItem
              key={id}
              value={`页面 ${label}`}
              onSelect={() => {
                setPage(id);
                setCommandOpen(false);
              }}
            >
              <Icon size={15} className="text-gold" />
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
        {sessions.length > 0 && (
          <CommandGroup heading="打开存档">
            {sessions.map((session) => (
              <CommandItem
                key={session.id}
                value={`存档 ${session.title}`}
                onSelect={() => {
                  openAdventure(session.id);
                  setCommandOpen(false);
                }}
              >
                <Feather size={15} className="text-green" />
                {session.title}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}

import type { PlayerCharacterSummary } from '@aipowered-trpg/domain';
import { UserRoundSearch } from 'lucide-react';

import { cn } from '../../lib/utils';

function characterOriginLabel(character: PlayerCharacterSummary): string {
  if (character.source === 'generated') return '本存档生成';
  return character.tier === 'supporting' ? '普通人物' : '重要人物';
}

/** 已解锁角色列表：名字、态度档位与来源/级别标签。 */
export function CharacterTabs({
  characters,
  selectedId,
  onSelect,
}: {
  characters: PlayerCharacterSummary[];
  selectedId: string;
  onSelect: (characterId: string) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="已解锁角色"
      className="panel h-fit space-y-2 p-3 lg:sticky lg:top-2"
    >
      {characters.map((character) => {
        const active = selectedId === character.characterId;
        return (
          <button
            key={character.characterId}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(character.characterId)}
            className={cn(
              'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors',
              active
                ? 'border-gold/50 bg-gold/10'
                : 'border-transparent hover:border-line hover:bg-panel-strong/70',
            )}
          >
            <UserRoundSearch
              size={17}
              className={cn('mt-0.5 shrink-0', active ? 'text-gold' : 'text-dim')}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">
                {character.displayName}
              </span>
              <small className="block truncate text-xs text-dim">
                {character.attitude?.band ?? '尚未形成明确印象'}
              </small>
            </span>
            <small className="shrink-0 pt-0.5 text-[11px] text-dim">
              {characterOriginLabel(character)}
            </small>
          </button>
        );
      })}
    </div>
  );
}

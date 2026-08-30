import type { TelexContact } from '@aipowered-trpg/domain';
import { TerminalSquare } from 'lucide-react';

import { cn } from '../../lib/utils';

/** 电报联系人列表：名字、号码与未读计数。 */
export function TelexContactList({
  contacts,
  selectedId,
  onSelect,
}: {
  contacts: TelexContact[];
  selectedId: string;
  onSelect: (contactId: string) => void;
}) {
  return (
    <aside className="panel h-fit space-y-2 p-3 lg:sticky lg:top-2" aria-label="电报联系人">
      {contacts.map((contact) => {
        const active = selectedId === contact.characterId;
        return (
          <button
            key={contact.characterId}
            type="button"
            onClick={() => onSelect(contact.characterId)}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors',
              active
                ? 'border-gold/50 bg-gold/10'
                : 'border-transparent hover:border-line hover:bg-panel-strong/70',
            )}
          >
            <TerminalSquare
              size={17}
              className={cn('shrink-0', active ? 'text-gold' : 'text-dim')}
            />
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm font-medium text-ink">
                {contact.displayName}
              </strong>
              <small className="block truncate text-xs text-dim">{contact.number}</small>
            </span>
            {contact.unreadCount > 0 && (
              <b className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red/85 px-1 text-[11px] font-semibold text-abyss">
                {contact.unreadCount}
              </b>
            )}
          </button>
        );
      })}
    </aside>
  );
}

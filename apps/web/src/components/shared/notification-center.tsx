import type { PlayerNotification } from '@aipowered-trpg/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { useNotificationsQuery, useSessionsQuery } from '../../api/queries';
import { requestOk } from '../../lib/api';
import { cn } from '../../lib/utils';

export function NotificationCenter() {
  const { data: sessionData } = useSessionsQuery();
  const sessionId = sessionData?.sessions[0]?.id ?? null;
  const { data } = useNotificationsQuery(sessionId);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<PlayerNotification[]>([]);
  const known = useRef(new Set<string>());
  const first = useRef(true);

  const items = data?.items ?? [];

  useEffect(() => {
    if (!data) return;
    if (!first.current) {
      const fresh = data.items.filter((item) => !known.current.has(item.id));
      if (fresh.length > 0) {
        setToasts((current) => [...current, ...fresh].slice(-3));
        window.setTimeout(
          () => setToasts((current) => current.filter((item) => !fresh.includes(item))),
          6000,
        );
      }
    }
    for (const item of data.items) known.current.add(item.id);
    first.current = false;
  }, [data]);

  const markRead = useMutation({
    mutationFn: (item: PlayerNotification) =>
      requestOk(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/notifications/${item.id}/read`,
        { method: 'POST' },
      ),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ['sessions', sessionId, 'notifications'] }),
  });

  const readAll = useMutation({
    mutationFn: () =>
      requestOk(`/api/v1/sessions/${encodeURIComponent(sessionId!)}/notifications/read-all`, {
        method: 'POST',
      }),
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ['sessions', sessionId, 'notifications'] }),
    onError: (error) => toast.error('操作失败', { description: String(error.message) }),
  });

  const unread = items.filter((item) => item.readAt === null).length;

  return (
    <>
      <button
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:border-gold/40 hover:text-ink"
        aria-label={`通知中心${unread > 0 ? `，${unread} 条未读` : ''}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={16} />
        {unread > 0 && (
          <b className="absolute -top-1.5 -right-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-abyss">
            {unread}
          </b>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.aside
            aria-label="通知中心"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className="panel absolute top-12 right-4 z-40 w-80 overflow-hidden p-3 shadow-xl"
          >
            <header className="mb-2 flex items-center justify-between px-1">
              <strong className="font-serif-cn text-sm">通知中心</strong>
              <button
                className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted transition-colors hover:text-ink disabled:opacity-40"
                onClick={() => readAll.mutate()}
                disabled={unread === 0 || readAll.isPending}
              >
                <CheckCheck size={13} /> 全部已读
              </button>
            </header>
            <div className="max-h-80 overflow-y-auto">
              {items.length === 0 && <p className="p-3 text-sm text-dim">目前没有通知。</p>}
              {items.map((item) => (
                <button
                  key={item.id}
                  className={cn(
                    'block w-full rounded-lg p-2.5 text-left transition-colors hover:bg-ink/5',
                    item.readAt ? 'opacity-60' : 'opacity-100',
                  )}
                  onClick={() => markRead.mutate(item)}
                >
                  <strong className="block text-[13px] font-semibold text-ink">{item.title}</strong>
                  <span className="block text-xs leading-relaxed text-muted">{item.message}</span>
                  <small className="mt-1 block text-[11px] text-dim">
                    第 {item.createdTurn} 回合
                  </small>
                </button>
              ))}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
      <div
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2"
        aria-live="polite"
      >
        <AnimatePresence>
          {toasts.map((item) => (
            <motion.article
              key={item.id}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.22 }}
              className="panel pointer-events-auto flex items-start gap-2 p-3 shadow-xl"
            >
              <div className="min-w-0 flex-1">
                <strong className="block text-[13px] text-gold">{item.title}</strong>
                <p className="text-xs leading-relaxed text-muted">{item.message}</p>
              </div>
              <button
                className="text-dim transition-colors hover:text-ink"
                aria-label="关闭通知"
                onClick={() => setToasts((current) => current.filter((c) => c.id !== item.id))}
              >
                <X size={13} />
              </button>
            </motion.article>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}

import { AnimatePresence, motion } from 'motion/react';
import {
  Brain,
  ContactRound,
  Feather,
  MapPinned,
  Menu,
  RadioTower,
  ScrollText,
  Settings2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import { useKeyboardShortcuts } from '../../hooks/use-keyboard-shortcuts';
import { useHealthQuery } from '../../api/queries';
import { useUiStore, type Page } from '../../stores/ui-store';
import { cn } from '../../lib/utils';
import { NotificationCenter } from '../shared/notification-center';

const NAVIGATION: Array<{ id: Page; label: string; icon: typeof ScrollText }> = [
  { id: 'overview', label: '工程概览', icon: ScrollText },
  { id: 'adventure', label: '冒险存档', icon: Feather },
  { id: 'map', label: '地图', icon: MapPinned },
  { id: 'memory', label: '分层记忆', icon: Brain },
  { id: 'dossiers', label: '角色档案', icon: ContactRound },
  { id: 'telex', label: '角色电报', icon: RadioTower },
  { id: 'models', label: '模型设置', icon: Settings2 },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { page, setPage, setCommandOpen } = useUiStore();
  const health = useHealthQuery();
  const communicationLabel = health.data?.world.presentation.communicationLabel ?? '通信';
  const productName = health.data?.world.presentation.productName ?? '本地叙事引擎';
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const shortcuts = useMemo(
    () => ({
      'mod+k': () => setCommandOpen(true),
      'mod+1': () => setPage('overview'),
      'mod+2': () => setPage('adventure'),
      'mod+3': () => setPage('map'),
      'mod+4': () => setPage('memory'),
      'mod+5': () => setPage('dossiers'),
      'mod+6': () => setPage('telex'),
      'mod+7': () => setPage('models'),
    }),
    [setCommandOpen, setPage],
  );
  useKeyboardShortcuts(shortcuts);

  return (
    <div className="flex min-h-screen">
      <Sidebar
        page={page}
        onNavigate={(id) => {
          setPage(id);
          setMobileNavOpen(false);
        }}
        communicationLabel={communicationLabel}
        productName={productName}
        className="hidden w-60 shrink-0 md:flex"
      />
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            className="fixed inset-0 z-40 bg-black/60 md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileNavOpen(false)}
          >
            <motion.nav
              className="h-full w-64 border-r border-line bg-panel-strong p-4"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'tween', duration: 0.2 }}
              onClick={(event) => event.stopPropagation()}
            >
              <SidebarContent
                page={page}
                onNavigate={(id) => {
                  setPage(id);
                  setMobileNavOpen(false);
                }}
                communicationLabel={communicationLabel}
                productName={productName}
              />
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>
      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-abyss/85 px-4 backdrop-blur-md md:px-6">
          <div className="flex items-center gap-3">
            <button
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted md:hidden"
              aria-label="打开导航"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={16} />
            </button>
            <span className="flex items-center gap-2 text-xs text-dim">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-green" />
              单人本机工作区
            </span>
          </div>
          <div className="relative flex items-center gap-3">
            <button
              className="hidden h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs text-dim transition-colors hover:border-gold/40 hover:text-muted sm:flex"
              onClick={() => setCommandOpen(true)}
            >
              搜索或跳转… <kbd className="rounded border border-line px-1 text-[10px]">Ctrl K</kbd>
            </button>
            <NotificationCenter />
            <span className="text-xs text-dim">{productName} · v0.7.0</span>
          </div>
        </header>
        <div className="flex-1 px-4 py-6 md:px-8 md:py-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function Sidebar({
  page,
  onNavigate,
  communicationLabel,
  productName,
  className,
}: {
  page: Page;
  onNavigate: (page: Page) => void;
  communicationLabel: string;
  productName: string;
  className?: string;
}) {
  return (
    <aside className={cn('flex-col border-r border-line bg-panel-strong/50 p-4', className)}>
      <SidebarContent
        page={page}
        onNavigate={onNavigate}
        communicationLabel={communicationLabel}
        productName={productName}
      />
    </aside>
  );
}

function SidebarContent({
  page,
  onNavigate,
  communicationLabel,
  productName,
}: {
  page: Page;
  onNavigate: (page: Page) => void;
  communicationLabel: string;
  productName: string;
}) {
  return (
    <>
      <button
        className="mb-6 flex items-center gap-2.5 rounded-xl p-2 text-left transition-colors hover:bg-ink/5"
        onClick={() => onNavigate('overview')}
        aria-label="返回工程概览"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-gold/35 bg-gold/10 text-gold">
          <Sparkles size={17} />
        </span>
        <span className="leading-tight">
          <strong className="block font-serif-cn text-sm text-ink">{productName}</strong>
          <small className="text-[10px] tracking-widest text-dim">AI TRPG WORKSPACE</small>
        </span>
      </button>
      <nav aria-label="主导航" className="flex flex-col gap-1">
        {NAVIGATION.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={cn(
              'flex h-10 items-center gap-2.5 rounded-lg px-3 text-sm transition-all',
              page === id
                ? 'bg-gold/12 font-medium text-gold shadow-[inset_0_0_0_1px_rgba(199,169,107,0.25)]'
                : 'text-muted hover:bg-ink/5 hover:text-ink',
            )}
            onClick={() => onNavigate(id)}
            aria-current={page === id ? 'page' : undefined}
          >
            <Icon size={16} />
            <span>{id === 'telex' ? `角色${communicationLabel}` : label}</span>
          </button>
        ))}
      </nav>
      <div className="mt-auto hidden rounded-xl border border-line bg-panel p-3 md:block">
        <div className="flex items-start gap-2">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-green" />
          <div>
            <strong className="text-xs text-ink">本地优先</strong>
            <p className="mt-0.5 text-[11px] leading-relaxed text-dim">
              存档与世界资料只保存在这台电脑上。
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

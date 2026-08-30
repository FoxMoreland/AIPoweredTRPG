import { lazy, Suspense } from 'react';

import { AppShell } from '../components/layout/app-shell';
import { CommandPalette } from '../components/shared/command-palette';
import { Skeleton } from '../components/ui/primitives';
import { useUiStore } from '../stores/ui-store';

const OverviewPage = lazy(() =>
  import('../features/overview/OverviewPage.js').then((m) => ({ default: m.OverviewPage })),
);
const CharacterDossierPage = lazy(() =>
  import('../features/dossiers/DossierPage.js').then((m) => ({ default: m.DossierPage })),
);
const TelexPage = lazy(() =>
  import('../features/telex/TelexPage.js').then((m) => ({ default: m.TelexPage })),
);
const MemoryPage = lazy(() =>
  import('../features/memory/MemoryPage.js').then((m) => ({ default: m.MemoryPage })),
);
const MapPage = lazy(() =>
  import('../features/map/MapPage.js').then((m) => ({ default: m.MapPage })),
);
const ModelSettingsPage = lazy(() =>
  import('../features/models/ModelSettingsPage.js').then((m) => ({
    default: m.ModelSettingsPage,
  })),
);
const AdventurePage = lazy(() =>
  import('../features/adventure/AdventurePage.js').then((m) => ({ default: m.AdventurePage })),
);

function PageSkeleton() {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4" aria-live="polite">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-32 w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    </div>
  );
}

export function App() {
  const { page, adventureSessionId, moveDraft, setPage } = useUiStore();

  return (
    <AppShell>
      <CommandPalette />
      <Suspense fallback={<PageSkeleton />}>
        {page === 'adventure' ? (
          <AdventurePage
            key={`${adventureSessionId ?? 'default'}:${moveDraft?.nonce ?? 0}`}
            initialSessionId={adventureSessionId}
            prefillMove={moveDraft}
          />
        ) : page === 'map' ? (
          <MapPage />
        ) : page === 'memory' ? (
          <MemoryPage />
        ) : page === 'dossiers' ? (
          <CharacterDossierPage />
        ) : page === 'telex' ? (
          <TelexPage />
        ) : page === 'models' ? (
          <ModelSettingsPage />
        ) : (
          <OverviewPage onNavigate={setPage} />
        )}
      </Suspense>
    </AppShell>
  );
}

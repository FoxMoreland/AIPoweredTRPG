import { create } from 'zustand';

export type Page = 'overview' | 'adventure' | 'map' | 'memory' | 'dossiers' | 'telex' | 'models';

export interface MoveDraft {
  sessionId: string;
  locationId: string;
  locationName: string;
  nonce: number;
}

interface UiState {
  page: Page;
  adventureSessionId: string | null;
  moveDraft: MoveDraft | null;
  commandOpen: boolean;
  setPage: (page: Page) => void;
  openAdventure: (sessionId: string | null, draft?: MoveDraft | null) => void;
  setAdventureSessionId: (sessionId: string | null) => void;
  setMoveDraft: (draft: MoveDraft | null) => void;
  setCommandOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  page: 'overview',
  adventureSessionId: null,
  moveDraft: null,
  commandOpen: false,
  setPage: (page) => set({ page }),
  openAdventure: (sessionId, draft = null) =>
    set({ page: 'adventure', adventureSessionId: sessionId, moveDraft: draft }),
  setAdventureSessionId: (adventureSessionId) => set({ adventureSessionId }),
  setMoveDraft: (moveDraft) => set({ moveDraft }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
}));

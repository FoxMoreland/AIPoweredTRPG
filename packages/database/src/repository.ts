import {
  GameStateSchema,
  NarrativeTurnSchema,
  WorldManifestSchema,
  type GameState,
  type WorldManifest,
} from '@aipowered-trpg/domain';
import { eq } from 'drizzle-orm';

import type { AppDatabase } from './client.js';
import { gameSessions, sessionStates, turns, worldPackages } from './schema.js';

export function saveWorldManifest(database: AppDatabase, input: WorldManifest): void {
  const manifest = WorldManifestSchema.parse(input);
  const now = new Date().toISOString();
  database.db
    .insert(worldPackages)
    .values({
      id: manifest.id,
      version: manifest.version,
      title: manifest.title,
      locale: manifest.locale,
      manifestJson: JSON.stringify(manifest),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: worldPackages.id,
      set: {
        version: manifest.version,
        title: manifest.title,
        locale: manifest.locale,
        manifestJson: JSON.stringify(manifest),
        updatedAt: now,
      },
    })
    .run();
}

export interface CreateGameSessionInput {
  id: string;
  worldId: string;
  title: string;
  initialState: unknown;
}

export function createGameSession(database: AppDatabase, input: CreateGameSessionInput): void {
  const state = GameStateSchema.parse(input.initialState);
  if (state.sessionId !== input.id || state.worldId !== input.worldId) {
    throw new Error('初始状态与会话标识不一致。');
  }
  const now = new Date().toISOString();

  database.db.transaction((transaction) => {
    transaction
      .insert(gameSessions)
      .values({
        id: input.id,
        worldId: input.worldId,
        title: input.title,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    transaction
      .insert(sessionStates)
      .values({
        sessionId: input.id,
        revision: 0,
        stateJson: JSON.stringify(state),
        updatedAt: now,
      })
      .run();
  });
}

export function getGameState(database: AppDatabase, sessionId: string): GameState | null {
  const row = database.db
    .select({ stateJson: sessionStates.stateJson })
    .from(sessionStates)
    .where(eq(sessionStates.sessionId, sessionId))
    .get();
  return row ? GameStateSchema.parse(JSON.parse(row.stateJson) as unknown) : null;
}

export interface SaveTurnInput {
  turn: unknown;
  nextState: unknown;
  modelMetadata?: Record<string, unknown>;
}

export function saveTurn(database: AppDatabase, input: SaveTurnInput): void {
  const turn = NarrativeTurnSchema.parse(input.turn);
  const state = GameStateSchema.parse(input.nextState);
  if (turn.sessionId !== state.sessionId) throw new Error('回合与状态所属会话不一致。');

  database.db.transaction((transaction) => {
    transaction
      .insert(turns)
      .values({
        id: turn.turnId,
        sessionId: turn.sessionId,
        sequence: turn.sequence,
        playerActionJson: JSON.stringify(turn.playerAction),
        resolutionJson: JSON.stringify(turn.resolution),
        narration: turn.narration,
        modelMetadataJson: input.modelMetadata ? JSON.stringify(input.modelMetadata) : null,
        createdAt: turn.createdAt,
      })
      .run();
    transaction
      .update(sessionStates)
      .set({
        revision: turn.sequence,
        stateJson: JSON.stringify(state),
        updatedAt: turn.createdAt,
      })
      .where(eq(sessionStates.sessionId, turn.sessionId))
      .run();
    transaction
      .update(gameSessions)
      .set({ updatedAt: turn.createdAt })
      .where(eq(gameSessions.id, turn.sessionId))
      .run();
  });
}

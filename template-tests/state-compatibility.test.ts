import { describe, expect, it } from 'vitest';

import { GameStateSchema } from '../packages/domain/src/game.js';

describe('single-player state compatibility', () => {
  for (const schemaVersion of [1, 2, 3, 4, 5]) {
    it(`normalizes synthetic V${schemaVersion} state without changing actor ownership or location`, () => {
      const state = GameStateSchema.parse({
        schemaVersion,
        sessionId: 'legacy-session',
        worldId: 'template-demo',
        worldRevisionId: 'template-demo@0.1.0',
        locationId: 'demo-hub',
        worldTime: { calendar: 'test', display: '测试时间', turn: 3 },
        player: {
          id: 'protagonist-demo',
          type: 'character',
          name: '旅行者',
          locationId: 'demo-hub',
        },
        entities: {},
        inventory: [
          { id: 'item-1', itemId: 'test-token', ownerId: 'protagonist-demo', quantity: 2 },
        ],
        campaignProgress: {
          campaignId: 'template-demo-campaign',
          chapterId: 'demo-chapter',
          activeSceneId: 'demo-opening',
        },
        knownLocationIds: ['demo-hub'],
        facts: ['already-known'],
      });
      // V1-V3 normalize to V4 in the existing single-pass transform; parsing
      // that result again upgrades to V5. Phase 0 records this baseline behavior.
      expect(state.schemaVersion).toBe(schemaVersion <= 3 ? 4 : 5);
      expect(GameStateSchema.parse(state).schemaVersion).toBe(5);
      expect(state.player.id).toBe('protagonist-demo');
      expect(state.locationId).toBe('demo-hub');
      expect(state.inventory[0]).toMatchObject({ ownerId: 'protagonist-demo', quantity: 2 });
      expect(state.facts).toEqual(['already-known']);
      expect(state.worldTime.turn).toBe(3);
    });
  }

  it('rejects unsupported state versions instead of silently converting them', () => {
    expect(() => GameStateSchema.parse({ schemaVersion: 99 })).toThrow();
  });
});

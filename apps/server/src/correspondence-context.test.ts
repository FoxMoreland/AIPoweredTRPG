import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadWorldPackage } from '@aipowered-trpg/content';
import {
  createDatabase,
  createMemoryRecord,
  createPlayableSession,
  getCampaignForSession,
  getGameState,
  importWorldPackage,
  insertTurnKnowledgeEvents,
  listStoryHistory,
} from '@aipowered-trpg/database';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildCorrespondenceContext,
  renderCorrespondenceContext,
} from './correspondence-context.js';
import { StoryArchiveService } from './story-archive.js';

const temporaryPaths: string[] = [];
const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle', import.meta.url),
);
const worldPath = fileURLToPath(
  new URL('../../../content/worlds/lauvigne-aubetoile', import.meta.url),
);

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('knowledge-safe correspondence context', () => {
  it('recalls a shared banquet and relevant telegram history without leaking private memory', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-correspondence-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '电报上下文测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: randomUUID(),
    });
    const state = getGameState(database, sessionId)!;
    const campaign = getCampaignForSession(database, sessionId);
    const targetId = 'character-moreland-ainsworth';
    const turnId = randomUUID();
    const now = new Date().toISOString();
    database.client
      .prepare(
        `INSERT INTO turns
         (id, session_id, sequence, player_action_json, resolution_json, narration, channel,
          target_entity_id, model_metadata_json, created_at)
         VALUES (?, ?, 1, ?, ?, ?, 'adventure', ?, NULL, ?)`,
      )
      .run(
        turnId,
        sessionId,
        JSON.stringify({
          id: randomUUID(),
          sessionId,
          text: '夏薇尔与莫尔兰德参加了今晚的庄园宴会。',
          inputMode: 'story',
          freedom: 50,
          channel: 'adventure',
          targetEntityId: targetId,
          submittedAt: now,
        }),
        JSON.stringify({
          accepted: true,
          intent: 'talk',
          targetEntityIds: [targetId],
          stateChanges: [],
          checks: [],
          sceneAdvanced: false,
        }),
        '宴会按计划结束。',
        targetId,
        now,
      );
    insertTurnKnowledgeEvents(database, {
      sessionId,
      turnId,
      turnSequence: 1,
      locationId: state.locationId,
      plotIds: state.campaignProgress.activePlotIds,
      playerId: state.player.id,
      sceneParticipantIds: [targetId],
      events: [
        {
          summary: '夏薇尔与莫尔兰德共同参加了今晚在晨星庄园举行的宴会。',
          entityIds: [targetId],
          factIds: ['event-banquet-tonight'],
          tags: ['宴会', '晨星庄园'],
          visibility: 'scene',
          source: 'continuity',
        },
        {
          summary: '夏薇尔在宴会后独自担忧自己的私人身份。',
          entityIds: [],
          factIds: [],
          tags: ['私人心理'],
          visibility: 'protagonist',
          source: 'continuity',
        },
      ],
      createdAt: now,
    });
    database.client
      .prepare(
        `INSERT INTO telex_messages
         (id, session_id, character_id, direction, body, status, source_turn_id, sent_at_turn,
          reply_to_id, origin, phase, ordinal, referenced_fact_ids_json, dispatch_job_id,
          read_at, created_at)
         VALUES (?, ?, ?, 'outgoing', '感谢您在宴会开始前替我确认席位。', 'sent', ?, 1,
                 NULL, 'player', 'after_action', 10, '[]', NULL, ?, ?)`,
      )
      .run(randomUUID(), sessionId, targetId, turnId, now, now);
    database.client
      .prepare(
        `INSERT INTO telex_messages
         (id, session_id, character_id, direction, body, status, source_turn_id, sent_at_turn,
          reply_to_id, origin, phase, ordinal, referenced_fact_ids_json, dispatch_job_id,
          read_at, created_at)
         VALUES (?, ?, ?, 'incoming', '宴会安排得十分周全，也感谢你的协助。', 'delivered', ?, 1,
                 NULL, 'initiative', 'before_narration', 30, '["knowledge:test"]', NULL, NULL, ?)`,
      )
      .run(randomUUID(), sessionId, targetId, turnId, now);
    createMemoryRecord(database, {
      id: 'memory-target-knows',
      sessionId,
      layer: 'episodic',
      kind: 'event',
      truthStatus: 'established',
      visibility: 'restricted',
      title: '宴会安排',
      summary: '莫尔兰德知道宴会按原定时间举行。',
      content: '宴会在今晚按原定时间举行，莫尔兰德亲自参加。',
      importance: 4,
      entityIds: [targetId],
      locationIds: [],
      plotIds: [],
      tags: ['宴会'],
      knownBy: [state.player.id, targetId],
      sourceTurnId: turnId,
      sourceTurnSequence: 1,
      stateRevision: 1,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
    });
    createMemoryRecord(database, {
      id: 'memory-author-secret',
      sessionId,
      layer: 'director',
      kind: 'clue',
      truthStatus: 'planned',
      visibility: 'author',
      title: '隐藏身份',
      summary: '莫尔兰德尚不知道的秘密。',
      content: '绝不能进入角色电报上下文。',
      importance: 5,
      entityIds: [targetId],
      locationIds: [],
      plotIds: [],
      tags: ['宴会'],
      knownBy: [],
      sourceTurnId: turnId,
      sourceTurnSequence: 1,
      stateRevision: 1,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
    });

    const context = buildCorrespondenceContext(database, {
      state,
      campaign,
      characterId: targetId,
      currentMessage: '感谢您参加今天的宴会。',
      purpose: '回复夏薇尔的宴会致谢',
      requiredFactIds: ['event-banquet-tonight'],
      budgetTokens: 20_000,
    });
    const rendered = renderCorrespondenceContext(context);

    expect(rendered).toContain('共同参加了今晚在晨星庄园举行的宴会');
    expect(rendered).toContain('宴会开始前替我确认席位');
    expect(rendered).toContain('莫尔兰德知道宴会按原定时间举行');
    expect(rendered).not.toContain('独自担忧自己的私人身份');
    expect(rendered).not.toContain('绝不能进入角色电报上下文');

    expect(() =>
      buildCorrespondenceContext(database, {
        state,
        campaign,
        characterId: targetId,
        currentMessage: '请确认这项我从未告诉你的秘密。',
        purpose: '验证不存在的必需事实',
        requiredFactIds: ['fact-never-known-by-target'],
        budgetTokens: 20_000,
      }),
    ).toThrow(/角色尚不知道/);

    const history = listStoryHistory(database, sessionId, { limit: 10 });
    expect(history.items[1]?.correspondenceEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ direction: 'outgoing', origin: 'player' }),
        expect.objectContaining({ direction: 'incoming', origin: 'initiative' }),
      ]),
    );
    const archive = new StoryArchiveService(database, path.join(root, 'story-archives'));
    await archive.materializeSession(sessionId);
    const markdown = await readFile(
      path.join(root, 'story-archives', sessionId, 'turns', '000001.md'),
      'utf8',
    );
    expect(markdown).toContain('## 发出的电报');
    expect(markdown).toContain('## 收到的电报');
    expect(markdown).toContain('主动来电');
    database.close();
  });
});

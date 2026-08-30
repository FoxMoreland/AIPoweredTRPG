import path from 'node:path';

import { loadWorldPackage } from '@aipowered-trpg/content';
import {
  GameStateSchema,
  findAreaLocationRoute,
  listAreaLocationDestinations,
  type GameStateV4,
} from '@aipowered-trpg/domain';
import { describe, expect, it } from 'vitest';

import {
  applyPreferenceWeightedDeltas,
  extractStoryLocationMentions,
  normalizeIntentProposal,
  parseDeterministicIntent,
  resolveAction,
} from './rule-engine.js';

const worldPath = path.resolve('content/worlds/lauvigne-aubetoile');

async function fixture() {
  const campaign = (await loadWorldPackage(worldPath)).campaigns[0]!;
  const state = GameStateSchema.parse({
    schemaVersion: 2,
    sessionId: '00000000-0000-4000-8000-000000000001',
    worldId: campaign.worldId,
    worldRevisionId: `${campaign.worldId}@0.6.0`,
    locationId: campaign.scenes[0]!.locationId,
    worldTime: { turn: 0 },
    campaignProgress: {
      campaignId: campaign.id,
      chapterId: campaign.chapterId,
      activeSceneId: campaign.entrySceneId,
      activePlotIds: [],
      completedSceneIds: [],
    },
    player: campaign.protagonist,
    entities: Object.fromEntries(campaign.entities.map((entity) => [entity.id, entity])),
    quests: Object.fromEntries(campaign.initialQuests.map((quest) => [quest.id, quest])),
    relationships: campaign.relationshipTargets.map((targetId) => ({
      sourceId: campaign.protagonist.id,
      targetId,
      metrics: {},
    })),
    flags: {},
    facts: campaign.initialFacts,
  });
  return { campaign, state };
}

describe('MVP deterministic rules', () => {
  it('parses common Chinese actions without forcing a story-node transition', async () => {
    const { campaign, state } = await fixture();
    const intent = parseDeterministicIntent('我环顾前庭，观察庄园入口。', state);
    expect(intent?.intent).toBe('observe');
    const decision = resolveAction(state, campaign, intent!);
    expect(decision.resolution.accepted).toBe(true);
    expect(decision.resolution.sceneAdvanced).toBe(false);
    expect(decision.nextState.campaignProgress.activeSceneId).toBe('arrival-at-aubetoile');
  });

  it('allows travel to a known reachable location without completing the current opportunity', async () => {
    const { campaign, state } = await fixture();
    const intent = parseDeterministicIntent('我现在前往学院正门。', state, campaign)!;
    const decision = resolveAction(state, campaign, intent, 'adventure', '我现在前往学院正门。');
    expect(decision.resolution.accepted).toBe(true);
    expect(decision.nextState.locationId).toBe('saint-vire-academy-gate');
    expect(decision.nextState.campaignProgress.activeSceneId).toBe('arrival-at-aubetoile');
  });

  it('allows a same-area destination in one action', async () => {
    const { campaign, state } = await fixture();
    state.locationId = 'aubetoile-front-court';
    state.player.locationId = 'aubetoile-front-court';
    state.flags.entryCeremonyComplete = true;
    state.flags.officeHandoverComplete = true;
    const intent = parseDeterministicIntent('前往末席办公室。', state, campaign)!;
    const decision = resolveAction(state, campaign, intent, 'adventure', '前往末席办公室。');
    expect(decision.resolution.accepted).toBe(true);
    expect(decision.resolution.approvedLocationPath).toEqual([
      'aubetoile-front-court',
      'aubetoile-gallery',
      'aubetoile-sixth-office',
    ]);
    expect(decision.nextState.locationId).toBe('aubetoile-sixth-office');
  });

  it('exposes every known interactive location in the current area', async () => {
    const { campaign, state } = await fixture();
    state.locationId = 'aubetoile-front-court';
    state.player.locationId = 'aubetoile-front-court';
    state.knownLocationIds = campaign.locations.map((location) => location.id);
    const destinations = listAreaLocationDestinations(state, campaign, state.locationId);
    expect(destinations.map((destination) => destination.id)).toEqual(
      expect.arrayContaining([
        'aubetoile-ceremony-hall',
        'aubetoile-council-room',
        'aubetoile-sixth-office',
        'aubetoile-gallery',
      ]),
    );
    expect(destinations.some((destination) => destination.id === 'saint-vire-campus')).toBe(false);
    expect(destinations.some((destination) => destination.id === 'saint-vire-academy-gate')).toBe(
      true,
    );
  });

  it('requires a gate for cross-area movement and permits gate-to-gate travel', async () => {
    const { campaign, state } = await fixture();
    state.locationId = 'aubetoile-front-court';
    state.player.locationId = 'aubetoile-front-court';
    state.knownLocationIds = campaign.locations.map((location) => location.id);
    expect(
      findAreaLocationRoute(state, campaign, 'aubetoile-front-court', 'saint-vire-academy-gate'),
    ).toMatchObject({ path: ['aubetoile-front-court', 'saint-vire-academy-gate'] });
    expect(
      findAreaLocationRoute(state, campaign, 'aubetoile-front-court', 'saint-vire-campus'),
    ).toBeNull();
    expect(
      findAreaLocationRoute(state, campaign, 'saint-vire-academy-gate', 'saint-vire-campus'),
    ).toMatchObject({ path: ['saint-vire-academy-gate', 'saint-vire-campus'] });
  });

  it('resolves owned office references without requiring the full location name', async () => {
    const { campaign, state } = await fixture();
    const intent = parseDeterministicIntent('前往自己的办公室。', state, campaign)!;
    expect(intent).toMatchObject({ intent: 'move', targetLocationId: 'aubetoile-sixth-office' });
  });

  it('keeps the protagonist addressable in deterministic character references', async () => {
    const { campaign, state } = await fixture();
    const intent = parseDeterministicIntent('我询问夏薇尔是否准备妥当。', state, campaign);
    expect(intent).toMatchObject({
      intent: 'talk',
      targetEntityIds: [campaign.protagonist.id],
    });
  });

  it('defers story movement validation until unresolved locations are materialized', async () => {
    const { campaign, state } = await fixture();
    const decision = resolveAction(
      state,
      campaign,
      {
        intent: 'move',
        targetEntityIds: [],
        targetLocationId: null,
        confidence: 1,
        ambiguity: null,
        backgroundNpcNeeds: [],
      },
      'adventure',
      '前往尚未建档的教室。',
      0,
      { deferLocationValidation: true },
    );

    expect(decision.resolution).toMatchObject({
      accepted: true,
      failureKind: 'none',
      approvedLocationPath: [],
    });
    expect(decision.nextState.locationId).toBe(state.locationId);
  });

  it('does not advance the campaign merely by accumulating accepted actions', async () => {
    const { campaign, state: initial } = await fixture();
    let state: GameStateV4 = initial;
    for (let index = 0; index < 25; index += 1) {
      const intent = parseDeterministicIntent('我观察眼前的场景和在场人物。', state)!;
      state = resolveAction(
        state,
        campaign,
        intent,
        'adventure',
        '我观察眼前的场景和在场人物。',
      ).nextState;
    }
    expect(state.campaignProgress.activeSceneId).toBe('arrival-at-aubetoile');
    expect(state.storyNodeStates['arrival-at-aubetoile']?.status).toBe('active');
  });

  it('allows study and public duty outside hard-coded location-name conventions', async () => {
    const { campaign, state } = await fixture();
    const study = resolveAction(
      state,
      campaign,
      {
        intent: 'study',
        targetEntityIds: [],
        targetLocationId: null,
        confidence: 1,
        ambiguity: null,
        backgroundNpcNeeds: [],
      },
      'adventure',
      '我在马车里复习今天的课程。',
    );
    expect(study.resolution).toMatchObject({ accepted: true, failureKind: 'none' });
    const duty = resolveAction(
      state,
      campaign,
      {
        intent: 'handle_duty',
        targetEntityIds: [],
        targetLocationId: null,
        confidence: 1,
        ambiguity: null,
        backgroundNpcNeeds: [],
      },
      'adventure',
      '我审阅随身携带的公文。',
    );
    expect(duty.resolution).toMatchObject({ accepted: true, failureKind: 'none' });
  });

  it('caps preference bonuses at five points and suppresses repeated positive farming', async () => {
    const { state } = await fixture();
    const targetId = state.relationships[0]!.targetId;
    const rule = {
      id: 'preference-respect-boundaries',
      polarity: 'like' as const,
      label: '尊重边界',
      concepts: ['先征求同意'],
      metricModifiers: { privateTrust: 2 },
    };
    const first = applyPreferenceWeightedDeltas(
      state,
      targetId,
      { privateTrust: 3 },
      [rule],
      [rule.id],
      { [rule.id]: 0 },
    );
    expect(first.state.relationships[0]?.metrics.privateTrust).toBe(5);
    const repeated = applyPreferenceWeightedDeltas(
      state,
      targetId,
      { privateTrust: 3 },
      [rule],
      [rule.id],
      { [rule.id]: 2 },
    );
    expect(repeated.state.relationships[0]?.metrics.privateTrust).toBe(3);
  });

  it('recognizes an explicit request for a telex number', async () => {
    const { state } = await fixture();
    const target = Object.values(state.entities).find((entity) => entity.id.includes('charlotte'))!;
    const intent = parseDeterministicIntent(`我询问${target.name}的电报专线号码。`, state);
    expect(intent).toMatchObject({ intent: 'request_telex_contact', targetEntityIds: [target.id] });
  });

  it('distinguishes document reading, public duty and academic study', async () => {
    const { state } = await fixture();
    expect(parseDeterministicIntent('请允许我阅读克莱尔递来的文件。', state)?.intent).toBe(
      'investigate',
    );
    expect(parseDeterministicIntent('我批示并表决这份议案。', state)?.intent).toBe('handle_duty');
    expect(parseDeterministicIntent('我在校园复习今天的课程。', state)?.intent).toBe('study');
  });

  it('overrides a model study misclassification and clarifies uncertain academic labels', async () => {
    const { state } = await fixture();
    expect(
      normalizeIntentProposal('我阅读桌上的档案。', state, {
        intent: 'study',
        targetEntityIds: [],
        confidence: 0.9,
        ambiguity: null,
        targetLocationId: null,
        backgroundNpcNeeds: [],
      }).intent,
    ).toBe('investigate');
    expect(
      normalizeIntentProposal('我先读一下。', state, {
        intent: 'study',
        targetEntityIds: [],
        confidence: 0.7,
        ambiguity: null,
        targetLocationId: null,
        backgroundNpcNeeds: [],
      }),
    ).toMatchObject({ intent: 'clarify' });
  });
});

describe('extractStoryLocationMentions', () => {
  const knownLabels = [
    '晨星庄园',
    '圣维尔校园',
    '圣维尔女子公学',
    '女子公学',
    '圣维尔女子公学教室',
    '教室',
    '庄园前庭',
    '前庭',
    '圣维尔城',
  ];
  const personNames = ['埃米莉', '夏薇尔', '夏洛蒂·阿斯特'];

  it('extracts unresolved destinations from movement verbs', () => {
    expect(
      extractStoryLocationMentions(
        '下课铃响起，夏薇尔与埃米莉一同前往学校食堂。',
        knownLabels,
        personNames,
      ),
    ).toEqual(['学校食堂']);
    expect(extractStoryLocationMentions('夏薇尔去食堂吃午饭。', knownLabels, personNames)).toEqual([
      '食堂',
    ]);
    expect(
      extractStoryLocationMentions('她决定前往图书馆借书。', knownLabels, personNames),
    ).toEqual(['图书馆']);
    expect(extractStoryLocationMentions('她们走向宿舍。', knownLabels, personNames)).toEqual([
      '宿舍',
    ]);
    expect(
      extractStoryLocationMentions('夏薇尔前往埃米莉的宿舍。', knownLabels, personNames),
    ).toEqual(['宿舍']);
  });

  it('skips known locations, person destinations and non-location phrases', () => {
    expect(extractStoryLocationMentions('夏薇尔来到教室上课。', knownLabels, personNames)).toEqual(
      [],
    );
    expect(extractStoryLocationMentions('回到圣维尔校园。', knownLabels, personNames)).toEqual([]);
    expect(extractStoryLocationMentions('随后返回晨星庄园。', knownLabels, personNames)).toEqual(
      [],
    );
    expect(extractStoryLocationMentions('去见埃米莉。', knownLabels, personNames)).toEqual([]);
    expect(extractStoryLocationMentions('出去散步一下。', knownLabels, personNames)).toEqual([]);
    expect(extractStoryLocationMentions('去那里看看。', knownLabels, personNames)).toEqual([]);
    expect(
      extractStoryLocationMentions(
        '一名叫艾玛的抄写员来到拥挤的前庭，负责登记来访文件。',
        knownLabels,
        personNames,
      ),
    ).toEqual([]);
  });
});

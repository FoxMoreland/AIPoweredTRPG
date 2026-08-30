import type { CampaignLocation, CampaignManifest } from './mvp.js';
import type { GameStateV4 } from './game.js';

export interface LocationRoute {
  path: string[];
  travelTurns: number;
}

export interface LocationDestination {
  id: string;
  name: string;
  areaId: string;
  areaName: string;
  isGate: boolean;
  travelTurns: number;
  path: string[];
  accessible: boolean;
  blockedReason: string | null;
}

function conditionSatisfied(state: GameStateV4, condition: unknown): boolean {
  if (!condition || typeof condition !== 'object') return true;
  const value = condition as Record<string, unknown>;
  if (value.type === 'flag') return state.flags[String(value.flag)] === value.equals;
  if (value.type === 'item')
    return state.inventory.some((item) => item.itemId === String(value.itemId));
  return true;
}

function isKnown(state: GameStateV4, location: CampaignLocation): boolean {
  return location.initiallyKnown || state.knownLocationIds.includes(location.id);
}

function isInteractive(location: CampaignLocation): boolean {
  return !['region', 'city', 'estate'].includes(location.scale);
}

const LOCATION_NOUNS = [
  '办公室',
  '宿舍',
  '房间',
  '会议室',
  '礼仪厅',
  '回廊',
  '前庭',
  '正门',
  '校园',
  '庄园',
  '学院',
] as const;

function hasLocationLabel(text: string, location: CampaignLocation): boolean {
  const labels = [location.name, ...location.aliases];
  if (labels.some((label) => text.includes(label))) return true;
  return LOCATION_NOUNS.some(
    (noun) => text.includes(noun) && labels.some((label) => label.includes(noun)),
  );
}

function incomingAccess(
  state: GameStateV4,
  campaign: CampaignManifest,
  destination: CampaignLocation,
): { accessible: boolean; blockedReason: string | null } {
  const incoming = campaign.locations.flatMap((location) =>
    location.connections
      .filter((connection) => connection.toLocationId === destination.id)
      .map((connection) => ({ location, connection })),
  );
  const restricted = incoming.filter(({ connection }) => connection.conditions.length > 0);
  if (restricted.length === 0) return { accessible: true, blockedReason: null };
  const allowed = restricted.some(({ connection }) =>
    connection.conditions.every((condition) => conditionSatisfied(state, condition)),
  );
  if (allowed) return { accessible: true, blockedReason: null };
  return {
    accessible: false,
    blockedReason:
      restricted.find(({ connection }) => connection.blockedReason)?.connection.blockedReason ??
      '当前权限不足。',
  };
}

function findLogicalAreaPath(
  campaign: CampaignManifest,
  from: CampaignLocation,
  to: CampaignLocation,
): string[] {
  const areaLocations = new Set(
    campaign.locations
      .filter((location) => location.areaId === from.areaId)
      .map((location) => location.id),
  );
  const queue: string[][] = [[from.id]];
  const visited = new Set([from.id]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const current = campaign.locations.find((location) => location.id === path.at(-1));
    if (!current) continue;
    for (const connection of current.connections) {
      if (!areaLocations.has(connection.toLocationId) || visited.has(connection.toLocationId))
        continue;
      const nextPath = [...path, connection.toLocationId];
      if (connection.toLocationId === to.id) return nextPath;
      visited.add(connection.toLocationId);
      queue.push(nextPath);
    }
  }
  return [from.id, to.id];
}

export function findAreaLocationRoute(
  state: GameStateV4,
  campaign: CampaignManifest,
  fromLocationId: string,
  toLocationId: string,
): LocationRoute | null {
  if (fromLocationId === toLocationId) return { path: [fromLocationId], travelTurns: 0 };
  const from = campaign.locations.find((location) => location.id === fromLocationId);
  const to = campaign.locations.find((location) => location.id === toLocationId);
  if (!from || !to || !isInteractive(to) || !isKnown(state, to)) return null;
  const access = incomingAccess(state, campaign, to);
  if (!access.accessible) return null;
  if (from.areaId === to.areaId)
    return { path: findLogicalAreaPath(campaign, from, to), travelTurns: 1 };
  if (!from.isGate || !to.isGate) return null;
  const connection = from.connections.find((candidate) => candidate.toLocationId === to.id);
  if (
    !connection ||
    !connection.conditions.every((condition) => conditionSatisfied(state, condition))
  )
    return null;
  return { path: [from.id, to.id], travelTurns: connection.travelTurns };
}

export function listAreaLocationDestinations(
  state: GameStateV4,
  campaign: CampaignManifest,
  fromLocationId: string,
): LocationDestination[] {
  const from = campaign.locations.find((location) => location.id === fromLocationId);
  if (!from) return [];
  const areaNames = new Map(campaign.areas.map((area) => [area.id, area.name]));
  const candidates = campaign.locations.filter(
    (location) =>
      location.id !== from.id &&
      isInteractive(location) &&
      isKnown(state, location) &&
      (location.areaId === from.areaId || (from.isGate && location.isGate)),
  );
  return candidates.flatMap((location) => {
    const access = incomingAccess(state, campaign, location);
    const route = findAreaLocationRoute(state, campaign, from.id, location.id);
    const sameArea = location.areaId === from.areaId;
    const gateConnection = sameArea
      ? null
      : from.connections.find((connection) => connection.toLocationId === location.id);
    const blockedReason =
      access.blockedReason ?? (!sameArea && !gateConnection ? '跨区域必须通过已登记门户。' : null);
    return [
      {
        id: location.id,
        name: location.name,
        areaId: location.areaId,
        areaName: areaNames.get(location.areaId) ?? location.areaId,
        isGate: location.isGate,
        travelTurns: route?.travelTurns ?? gateConnection?.travelTurns ?? 1,
        path: route?.path ?? [from.id, location.id],
        accessible: Boolean(route) && !blockedReason,
        blockedReason,
      },
    ];
  });
}

export function resolveOwnedLocationReference(
  text: string,
  state: GameStateV4,
  campaign: CampaignManifest,
): string | null {
  const ownership = /(?:我的|自己的|本人(?:的)?)/u.test(text);
  const exactCandidates = campaign.locations.filter((location) => {
    if (!isInteractive(location) || !isKnown(state, location)) return false;
    if (ownership && !location.ownerCharacterIds.includes(state.player.id)) return false;
    return [location.name, ...location.aliases].some((label) => text.includes(label));
  });
  if (exactCandidates.length === 1) return exactCandidates[0]!.id;
  const candidates = campaign.locations.filter((location) => {
    if (!isInteractive(location) || !isKnown(state, location)) return false;
    if (ownership && !location.ownerCharacterIds.includes(state.player.id)) return false;
    return hasLocationLabel(text, location);
  });
  const area = campaign.areas.find((candidate) =>
    [candidate.name, ...candidate.aliases].some((label) => text.includes(label)),
  );
  if (area && !ownership) {
    const gate = campaign.locations.find(
      (location) => location.areaId === area.id && location.isGate && isKnown(state, location),
    );
    if (gate) return gate.id;
  }
  return candidates.length === 1 ? candidates[0]!.id : null;
}

export function findLocalGateForDestination(
  state: GameStateV4,
  campaign: CampaignManifest,
  currentLocationId: string,
  destinationId: string,
): CampaignLocation | null {
  const current = campaign.locations.find((location) => location.id === currentLocationId);
  const destination = campaign.locations.find((location) => location.id === destinationId);
  if (!current || !destination || current.areaId === destination.areaId) return null;
  if (destination.isGate) return null;
  if (current.isGate) {
    return (
      campaign.locations.find(
        (location) =>
          location.areaId === destination.areaId &&
          location.isGate &&
          isKnown(state, location) &&
          current.connections.some((connection) => connection.toLocationId === location.id),
      ) ?? null
    );
  }
  return (
    campaign.locations.find(
      (location) =>
        location.areaId === current.areaId &&
        location.isGate &&
        isKnown(state, location) &&
        findAreaLocationRoute(state, campaign, current.id, location.id),
    ) ?? null
  );
}

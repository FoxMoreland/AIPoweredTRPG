import type {
  ContinuityFinding,
  ContinuityFindingCategory,
  ContinuityReport,
} from '@aipowered-trpg/domain';

type EvidenceEntry = {
  id: string;
  source: string;
};

const EVIDENCE_RULES: Record<ContinuityFindingCategory, (entry: EvidenceEntry) => boolean> = {
  resolution_contradiction: (entry) => entry.id === 'current-resolution',
  canonical_contradiction: (entry) => entry.id === 'canonical-facts',
  knowledge_boundary_violation: (entry) =>
    entry.id === 'canonical-facts' ||
    entry.id.startsWith('lore:') ||
    entry.id.startsWith('memory:') ||
    entry.id.startsWith('thread:') ||
    entry.id.startsWith('telex:') ||
    entry.source === 'dossier' ||
    entry.source === 'current_message' ||
    entry.source === 'thread' ||
    entry.source === 'knowledge_event' ||
    entry.source === 'memory' ||
    entry.source === 'open_thread' ||
    entry.id.startsWith('state-fact:'),
  presence_or_location_contradiction: (entry) => entry.id === 'current-scene',
  player_agency_violation: (entry) => entry.id === 'player-input-contract',
  persistent_state_contradiction: (entry) =>
    entry.id === 'current-resolution' ||
    entry.id === 'current-scene' ||
    entry.id === 'canonical-facts' ||
    entry.id.startsWith('state-fact:'),
};

export const CONTINUITY_CONTRACT = `你是保守、证据驱动的连续性检查器，不是剧情编辑或节奏审查员。
只报告以下六类必须阻止发布的可验证硬冲突：resolution_contradiction、canonical_contradiction、knowledge_boundary_violation、presence_or_location_contradiction、player_agency_violation、persistent_state_contradiction。
每个finding必须引用待检查正文中逐字存在的narrationQuote，并提供本轮方括号中真实存在、且足以支持该类别判断的evidenceEntryIds。无法指出原文和证据时不得报告。
sceneAdvanced=false只表示没有完成剧情节点，不表示地点或剧情被冻结；人物仍可自由移动、对话、调查、学习、处理公务并产生合理进展。
stateChanges只记录持久机械状态变化，不是叙事允许内容的穷举。合理的环境细节、人物表情、即时反应、行动直接后果和不改变持久状态的场景内推进均不构成冲突。
NPC要求玩家作选择不等于替玩家作出选择。只有正文明确替玩家作出尚未由玩家决定的关键选择，才是player_agency_violation。
不要检查文风、节奏、篇幅、自由度偏好或剧情是否推进得太多；对此拿不准时必须返回空findings，不得预防性报错。
不要检查玩家剧情声明是否逐项覆盖、是否使用原句或低影响动作是否被省略；该职责由独立story_coverage模型承担。
剧情机会、任务、开放事项和普通Lore是建议或背景，不是行动义务；玩家搁置、偏离或拒绝它们绝不构成冲突。剧情模式中玩家已经明确声明的选择不构成player_agency_violation。
只返回符合JSON Schema的对象。`;

export function adjudicateContinuityReport(
  report: ContinuityReport,
  entries: readonly EvidenceEntry[],
  narration: string,
): ContinuityFinding[] {
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  return report.findings.filter((finding) => {
    if (!containsQuote(narration, finding.narrationQuote)) return false;
    const evidence = finding.evidenceEntryIds.map((id) => entriesById.get(id));
    if (evidence.some((entry) => !entry)) return false;
    return evidence.some((entry) => entry && EVIDENCE_RULES[finding.category](entry));
  });
}

export function formatContinuityFinding(finding: ContinuityFinding): string {
  return `[${finding.category}] ${finding.message}（正文：“${finding.narrationQuote}”；证据：${finding.evidenceEntryIds.join('、')}）`;
}

function containsQuote(narration: string, quote: string): boolean {
  const normalize = (value: string) => value.replaceAll(/\s+/gu, ' ').trim();
  const normalizedQuote = normalize(quote);
  return normalizedQuote.length > 0 && normalize(narration).includes(normalizedQuote);
}

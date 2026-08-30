/** 这些错误码表示存在被连续性检查拦截的候选正文，可由玩家自行承担剧透风险后查看。 */
export const CONTINUITY_DRAFT_ERROR_CODES = [
  'continuity_conflict',
  'npc_voice_consistency_conflict',
  'story_directive_not_narrated',
] as const;

export function canViewContinuityDraft(errorCode: string | null): boolean {
  return CONTINUITY_DRAFT_ERROR_CODES.includes(
    (errorCode ?? '') as (typeof CONTINUITY_DRAFT_ERROR_CODES)[number],
  );
}

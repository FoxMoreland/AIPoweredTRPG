export const memoryTabs = [
  { id: 'story', label: '历史剧情' },
  { id: 'pending', label: '待办事项' },
  { id: 'plot', label: '主线任务' },
  { id: 'history', label: '历史事件' },
  { id: 'relationship', label: '人物关系' },
  { id: 'clue', label: '已知线索' },
] as const;

export type MemorySectionId = (typeof memoryTabs)[number]['id'];

import { z } from 'zod';

export const LoreEntryTypeSchema = z.enum([
  'character',
  'location',
  'faction',
  'item',
  'event',
  'concept',
  'rule',
]);

export const WorldRelationSchema = z.object({
  targetId: z.string().min(1),
  type: z.string().min(1),
  description: z.string().max(500).optional(),
});

export const LoreEntryMetadataSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  type: LoreEntryTypeSchema,
  title: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  triggers: z.array(z.string().min(1)).default([]),
  tags: z.array(z.string().min(1)).default([]),
  priority: z.number().int().min(0).max(100).default(50),
  alwaysInclude: z.boolean().default(false),
  relations: z.array(WorldRelationSchema).default([]),
});

export const WorldManifestSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  title: z.string().min(1),
  locale: z.string().min(2).default('zh-CN'),
  summary: z.string().default(''),
  entrypoints: z.array(z.string().min(1)).default([]),
  rules: z.array(z.string().min(1)).default([]),
  presentation: z
    .object({
      productName: z.string().min(1).default('AI 驱动文游'),
      communicationLabel: z.string().min(1).default('通信'),
      contactLabel: z.string().min(1).default('联系人'),
      sendLabel: z.string().min(1).default('发送'),
      receiveLabel: z.string().min(1).default('接收'),
    })
    .default({
      productName: 'AI 驱动文游',
      communicationLabel: '通信',
      contactLabel: '联系人',
      sendLabel: '发送',
      receiveLabel: '接收',
    }),
});

export type LoreEntryType = z.infer<typeof LoreEntryTypeSchema>;
export type WorldRelation = z.infer<typeof WorldRelationSchema>;
export type LoreEntryMetadata = z.infer<typeof LoreEntryMetadataSchema>;
export type WorldManifest = z.infer<typeof WorldManifestSchema>;

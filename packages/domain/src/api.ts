import { z } from 'zod';

export const APP_VERSION = '0.7.0';

export const ApiProblemSchema = z.object({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.number().int(),
  detail: z.string(),
  instance: z.string().optional(),
  code: z.string(),
});

export const AppConfigSchema = z.object({
  version: z.string(),
  locale: z.string(),
  storage: z.literal('local-sqlite'),
  ai: z.object({
    configured: z.boolean(),
    endpoint: z.string().url().nullable(),
    model: z.string().nullable(),
  }),
});

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  database: z.object({
    status: z.literal('ready'),
    migrationCount: z.number().int().nonnegative(),
  }),
  storage: z
    .object({
      status: z.enum(['ready', 'multiple_roots_detected']),
      canonicalRoot: z.literal('apps/server/.data'),
      alternateDataRootDetected: z.boolean(),
    })
    .default({
      status: 'ready',
      canonicalRoot: 'apps/server/.data',
      alternateDataRootDetected: false,
    }),
  archives: z
    .object({
      status: z.enum(['ready', 'degraded']),
      story: z.object({
        pending: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
      }),
      npc: z.object({
        pending: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
      }),
      location: z.object({
        pending: z.number().int().nonnegative(),
        failed: z.number().int().nonnegative(),
      }),
    })
    .default({
      status: 'ready',
      story: { pending: 0, failed: 0 },
      npc: { pending: 0, failed: 0 },
      location: { pending: 0, failed: 0 },
    }),
  ai: z.object({
    status: z.enum(['configured', 'unconfigured']),
    endpoint: z.string().url().nullable(),
    model: z.string().nullable(),
    source: z.enum(['profile', 'environment', 'none']).default('none'),
    activeProfileName: z.string().nullable().default(null),
    configuredRoleCount: z.number().int().nonnegative().default(0),
    totalRoleCount: z.number().int().nonnegative().default(12),
  }),
  world: z
    .object({
      id: z.string().min(1),
      title: z.string().min(1),
      presentation: z.object({
        productName: z.string().min(1),
        communicationLabel: z.string().min(1),
        contactLabel: z.string().min(1),
        sendLabel: z.string().min(1),
        receiveLabel: z.string().min(1),
      }),
    })
    .default({
      id: 'unknown-world',
      title: 'AI 驱动文游',
      presentation: {
        productName: 'AI 驱动文游',
        communicationLabel: '通信',
        contactLabel: '联系人',
        sendLabel: '发送',
        receiveLabel: '接收',
      },
    }),
});

export const ArchiveMaintenanceResponseSchema = z.object({
  status: z.enum(['ready', 'degraded']),
  story: z.object({
    pending: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  npc: z.object({
    pending: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  location: z.object({
    pending: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
});

export const PlotTaskViewItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  objective: z.string().min(1),
  summary: z.string().default(''),
  status: z.enum(['active', 'completed']),
  completedTurn: z.number().int().nonnegative().nullable().default(null),
  completionTurnId: z.string().nullable().default(null),
  completionSummary: z.string().nullable().default(null),
});

export const PlotTaskListResponseSchema = z.object({
  active: PlotTaskViewItemSchema.nullable(),
  completed: z.array(PlotTaskViewItemSchema),
});

export type ApiProblem = z.infer<typeof ApiProblemSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type ArchiveMaintenanceResponse = z.infer<typeof ArchiveMaintenanceResponseSchema>;
export type PlotTaskViewItem = z.infer<typeof PlotTaskViewItemSchema>;
export type PlotTaskListResponse = z.infer<typeof PlotTaskListResponseSchema>;

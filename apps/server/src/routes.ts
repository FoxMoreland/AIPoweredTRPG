import {
  getMemoryDetail,
  listMemories,
  listSessions,
  MemoryRepositoryError,
  type AppDatabase,
} from '@aipowered-trpg/database';
import {
  AuthorStatusResponseSchema,
  MemoryListResponseSchema,
  MemorySectionSchema,
  MemoryViewItemSchema,
  MemoryViewSchema,
  SessionListResponseSchema,
} from '@aipowered-trpg/domain';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { AuthorAccessError, type AuthorAccessService } from './author-access.js';

const AUTHOR_COOKIE = 'trpg_author_session';
const MemoryQuerySchema = z.object({
  section: MemorySectionSchema.default('all'),
  view: MemoryViewSchema.default('player'),
  search: z.string().trim().max(200).optional(),
  entityId: z.string().trim().max(160).optional(),
  tag: z.string().trim().max(160).optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const DetailQuerySchema = z.object({ view: MemoryViewSchema.default('player') });
const PasswordBodySchema = z.object({ password: z.string().max(1000) });
const SetupBodySchema = PasswordBodySchema.extend({ confirmation: z.string().max(1000) });

export function registerApiRoutes(
  app: FastifyInstance,
  database: AppDatabase,
  authorAccess: AuthorAccessService,
): void {
  app.get('/api/v1/sessions', () =>
    SessionListResponseSchema.parse({ sessions: listSessions(database) }),
  );

  app.get('/api/v1/sessions/:sessionId/memories', async (request, reply) => {
    const params = z.object({ sessionId: z.string().min(1) }).parse(request.params);
    const query = MemoryQuerySchema.parse(request.query);
    if (query.view === 'author' && !authorAccess.isUnlocked(request.cookies[AUTHOR_COOKIE]))
      return sendProblem(reply, 401, 'author_locked', '作者视角需要先解锁。', request.url);
    try {
      return MemoryListResponseSchema.parse(listMemories(database, params.sessionId, query));
    } catch (error) {
      if (error instanceof MemoryRepositoryError && error.code === 'session_not_found')
        return sendProblem(reply, 404, error.code, error.message, request.url);
      throw error;
    }
  });

  app.get('/api/v1/sessions/:sessionId/memories/:memoryId', async (request, reply) => {
    const params = z
      .object({ sessionId: z.string().min(1), memoryId: z.string().min(1) })
      .parse(request.params);
    const query = DetailQuerySchema.parse(request.query);
    if (query.view === 'author' && !authorAccess.isUnlocked(request.cookies[AUTHOR_COOKIE]))
      return sendProblem(reply, 401, 'author_locked', '作者视角需要先解锁。', request.url);
    try {
      const item = getMemoryDetail(database, params.sessionId, params.memoryId, query.view);
      if (!item) return sendProblem(reply, 404, 'not_found', '记忆不存在。', request.url);
      return MemoryViewItemSchema.parse(item);
    } catch (error) {
      if (error instanceof MemoryRepositoryError && error.code === 'session_not_found')
        return sendProblem(reply, 404, error.code, error.message, request.url);
      throw error;
    }
  });

  app.get('/api/v1/author/status', async (request) =>
    AuthorStatusResponseSchema.parse(await authorAccess.getStatus(request.cookies[AUTHOR_COOKIE])),
  );

  app.post('/api/v1/author/setup', async (request, reply) => {
    const body = SetupBodySchema.parse(request.body);
    try {
      const session = await authorAccess.setup(body.password, body.confirmation);
      setAuthorCookie(reply, session.token);
      return AuthorStatusResponseSchema.parse({
        configured: true,
        available: true,
        unlocked: true,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      return handleAuthorError(error, request.url, reply);
    }
  });

  app.post('/api/v1/author/unlock', async (request, reply) => {
    const body = PasswordBodySchema.parse(request.body);
    try {
      const session = await authorAccess.unlock(body.password);
      setAuthorCookie(reply, session.token);
      return AuthorStatusResponseSchema.parse({
        configured: true,
        available: true,
        unlocked: true,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      return handleAuthorError(error, request.url, reply);
    }
  });

  app.post('/api/v1/author/lock', async (request, reply) => {
    authorAccess.lock(request.cookies[AUTHOR_COOKIE]);
    reply.clearCookie(AUTHOR_COOKIE, { path: '/api/v1' });
    const status = await authorAccess.getStatus();
    return AuthorStatusResponseSchema.parse(status);
  });
}

function setAuthorCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(AUTHOR_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/api/v1',
    maxAge: 30 * 60,
  });
}

function handleAuthorError(error: unknown, instance: string, reply: FastifyReply) {
  if (!(error instanceof AuthorAccessError)) throw error;
  const status =
    error.code === 'rate_limited' ? 429 : error.code === 'already_configured' ? 409 : 400;
  return sendProblem(reply, status, error.code, error.message, instance);
}

function sendProblem(
  reply: FastifyReply,
  status: number,
  code: string,
  detail: string,
  instance: string,
) {
  return reply
    .status(status)
    .type('application/problem+json')
    .send({
      type: `https://aipowered-trpg.local/problems/${code}`,
      title: status === 404 ? '资源不存在' : status === 401 ? '需要授权' : '请求无法处理',
      status,
      detail,
      instance,
      code,
    });
}

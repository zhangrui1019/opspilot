import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import {
  acceptInvite,
  createInvite,
  createTeam,
  login,
  logout,
  listInvites,
  listMembers,
  register,
  removeMember,
  resolveSession,
  switchTeam,
  transferOwnership,
  revokeInvite
} from './service.js';

const COOKIE = 'opspilot_session';
const COOKIE_OPTIONS = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  maxAge: 30 * 24 * 60 * 60
};

function tokenFrom(request: FastifyRequest): string | undefined {
  return request.cookies?.[COOKIE];
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE, token, COOKIE_OPTIONS);
}

function publicSession(session: { user: unknown; teams: unknown; tenantId: string }) {
  return { user: session.user, teams: session.teams, tenantId: session.tenantId };
}

/** Registers auth routes and a guard for every other /api route. */
export async function registerAuth(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    if (request.url.startsWith('/api/auth/')) return;
    if (request.url === '/api/health') return;

    const session = await resolveSession(tokenFrom(request));
    if (!session) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
    }
    request.auth = session;
  });

  app.post(
    '/api/auth/register',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'name', 'teamName'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', maxLength: 254 },
            password: { type: 'string', minLength: 8, maxLength: 200 },
            name: { type: 'string', minLength: 1, maxLength: 80 },
            teamName: { type: 'string', minLength: 1, maxLength: 80 }
          }
        }
      }
    },
    async (request, reply) => {
      const body = request.body as {
        email: string;
        password: string;
        name: string;
        teamName: string;
      };
      const session = await register(body);
      setSessionCookie(reply, session.token);
      return reply.code(201).send(publicSession(session));
    }
  );

  app.post(
    '/api/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', maxLength: 254 },
            password: { type: 'string', maxLength: 200 }
          }
        }
      }
    },
    async (request, reply) => {
      const body = request.body as { email: string; password: string };
      const session = await login(body.email, body.password);
      setSessionCookie(reply, session.token);
      return publicSession(session);
    }
  );

  app.post('/api/auth/logout', async (request, reply) => {
    await logout(tokenFrom(request));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const session = await resolveSession(tokenFrom(request));
    if (!session) return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
    return publicSession(session);
  });

  app.post(
    '/api/auth/switch-team',
    {
      schema: {
        body: {
          type: 'object',
          required: ['tenantId'],
          additionalProperties: false,
          properties: { tenantId: { type: 'string', minLength: 1, maxLength: 64 } }
        }
      }
    },
    async (request) => {
      const token = tokenFrom(request);
      if (!token) throw new AppError('Unauthorized', 401, 'unauthorized');
      const body = request.body as { tenantId: string };
      return publicSession(await switchTeam(token, body.tenantId));
    }
  );

  app.post(
    '/api/teams',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          additionalProperties: false,
          properties: { name: { type: 'string', minLength: 1, maxLength: 80 } }
        }
      }
    },
    async (request) => {
      const token = tokenFrom(request);
      if (!token) throw new AppError('Unauthorized', 401, 'unauthorized');
      const body = request.body as { name: string };
      return { team: await createTeam(token, body.name) };
    }
  );

  app.get('/api/teams/members', async (request) => ({
    members: await listMembers(request.auth!.tenantId)
  }));

  app.get('/api/teams/invites', async (request) => ({
    invites: await listInvites(request.auth!.user.id, request.auth!.tenantId)
  }));

  app.delete(
    '/api/teams/members/:userId',
    {
      schema: {
        params: {
          type: 'object',
          required: ['userId'],
          properties: { userId: { type: 'string', minLength: 1, maxLength: 64 } }
        }
      }
    },
    async (request, reply) => {
      await removeMember(
        request.auth!.user.id,
        request.auth!.tenantId,
        (request.params as { userId: string }).userId
      );
      return { ok: true };
    }
  );

  app.post(
    '/api/teams/transfer-owner',
    {
      schema: {
        body: {
          type: 'object',
          required: ['userId'],
          additionalProperties: false,
          properties: { userId: { type: 'string', minLength: 1, maxLength: 64 } }
        }
      }
    },
    async (request) => {
      const body = request.body as { userId: string };
      await transferOwnership(request.auth!.user.id, request.auth!.tenantId, body.userId);
      return { ok: true };
    }
  );

  app.delete(
    '/api/teams/invites/:id',
    {
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', minLength: 1, maxLength: 64 } }
        }
      }
    },
    async (request, reply) => {
      const ok = await revokeInvite(
        request.auth!.user.id,
        request.auth!.tenantId,
        (request.params as { id: string }).id
      );
      if (!ok) return reply.code(404).send({ error: 'Invite not found', code: 'not_found' });
      return { ok: true };
    }
  );

  app.post(
    '/api/teams/invites',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: {
            email: { type: 'string', maxLength: 254 },
            role: { type: 'string', enum: ['member', 'owner'] }
          }
        }
      }
    },
    async (request) => {
      const body = request.body as { email: string; role?: string };
      const created = await createInvite(
        request.auth!.user.id,
        request.auth!.tenantId,
        body.email,
        body.role || 'member'
      );
      const origin = `${request.protocol}://${request.headers.host}`;
      return {
        invite: created.invite,
        link: `${origin}/invite.html?token=${encodeURIComponent(created.token)}`
      };
    }
  );

  app.post(
    '/api/teams/invites/accept',
    {
      schema: {
        body: {
          type: 'object',
          required: ['token'],
          additionalProperties: false,
          properties: { token: { type: 'string', minLength: 10, maxLength: 200 } }
        }
      }
    },
    async (request) => {
      const body = request.body as { token: string };
      const accepted = await acceptInvite(body.token, request.auth!.user);
      return {
        team: accepted.team,
        session: await switchTeam(request.auth!.token, accepted.team.id).then(publicSession)
      };
    }
  );
}

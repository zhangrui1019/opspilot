import Fastify, { type FastifyError } from 'fastify';
import fastifyStatic from '@fastify/static';
import cookie from '@fastify/cookie';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { AppError } from './errors.js';
import { startBot } from './bot.js';
import {
  completeTask,
  createTask,
  initialize,
  listTasks,
  pool,
  summary
} from './db.js';
import { generateWeeklyReview } from './ai/weeklyReview.js';
import { generateTaskDraft } from './ai/taskDraft.js';
import {
  createSource,
  deleteSource,
  generateBrief,
  getSettings,
  latestBrief,
  listSources,
  saveSettings
} from './repositories/briefs.js';
import { startBriefScheduler } from './briefs/scheduler.js';
import { pushBriefToTelegram } from './briefs/push.js';
import { enrichBriefWithAI } from './briefs/ai.js';
import { registerAuth } from './auth/routes.js';
import { ensureDemoUser } from './auth/service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');
const tenantId = config.defaultTenantId;

const app = Fastify({ logger: true });
await app.register(cookie);
await registerAuth(app);

/**
 * Convert validation and domain errors to stable API responses. Unknown errors
 * are logged with the request id and return a generic 500 without internals.
 */
app.setErrorHandler((error: FastifyError, request, reply) => {
  if (error.validation) {
    return reply.code(400).send({ error: 'Invalid request', details: error.validation });
  }
  if (error instanceof AppError) {
    return reply.code(error.statusCode).send({ error: error.message, code: error.code });
  }
  // Preserve well-formed 4xx errors from Fastify (e.g. 415 unsupported media
  // type) instead of turning them into a misleading 500.
  if (typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
    return reply.code(error.statusCode).send({ error: error.message, code: error.code });
  }
  request.log.error(error);
  return reply.code(500).send({ error: 'Internal server error' });
});

await initialize();
await ensureDemoUser();

function tenantOf(request: { auth?: { tenantId: string } }): string {
  return request.auth?.tenantId || config.defaultTenantId;
}

await app.register(fastifyStatic, {
  root: publicDir,
  prefix: '/'
});

app.get('/api/health', async () => ({ ok: true, name: 'opspilot', version: '0.1.0' }));

app.get('/api/summary', async (request) => summary(tenantOf(request)));

app.get('/api/ai/status', async () => ({
  enabled: config.aiEnabled,
  model: config.aiEnabled ? config.piModel : null
}));

app.get('/api/tasks', async (request) => {
  const query = request.query as { open?: string };
  const openOnly = query.open === 'true';
  return {
    tasks: await listTasks(tenantOf(request), openOnly),
    summary: await summary(tenantOf(request))
  };
});

app.post(
  '/api/tasks',
  {
    schema: {
      body: {
        type: 'object',
        required: ['title'],
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 160 },
          assignee: { type: 'string', maxLength: 40 },
          dueAt: { type: 'string', maxLength: 40 }
        }
      }
    }
  },
  async (request) => {
    const body = request.body as { title: string; assignee?: string; dueAt?: string };
    const task = await createTask(tenantOf(request), {
      title: body.title,
      assignee: body.assignee,
      dueAt: body.dueAt,
      source: 'web'
    });
    return { task, summary: await summary(tenantOf(request)) };
  }
);

app.post('/api/ai/weekly-review', async (request) => {
  if (config.aiWorkerUrl) {
    const response = await fetch(`${config.aiWorkerUrl.replace(/\/$/, '')}/weekly-review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.aiWorkerToken ? { Authorization: `Bearer ${config.aiWorkerToken}` } : {})
      },
      body: JSON.stringify({ tenantId: tenantOf(request) })
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new AppError(
        String(payload.error || 'AI worker request failed'),
        response.status,
        'ai_worker_failed'
      );
    }
    return payload;
  }
  return generateWeeklyReview(tenantOf(request));
});

app.post(
  '/api/ai/task-capture',
  {
    schema: {
      body: {
        type: 'object',
        required: ['text'],
        additionalProperties: false,
        properties: { text: { type: 'string', minLength: 1, maxLength: 2000 } }
      }
    }
  },
  async (request) => {
    const text = (request.body as { text: string }).text;
    if (config.aiWorkerUrl) {
      const response = await fetch(`${config.aiWorkerUrl.replace(/\/$/, '')}/task-capture`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.aiWorkerToken ? { Authorization: `Bearer ${config.aiWorkerToken}` } : {})
        },
        body: JSON.stringify({ text })
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        throw new AppError(
          String(payload.error || 'AI worker request failed'),
          response.status,
          'ai_worker_failed'
        );
      }
      return payload;
    }
    return generateTaskDraft(text);
  }
);

app.post(
  '/api/briefs/generate',
  async (request) => {
    const brief = await generateBrief(tenantOf(request));
    return enrichBriefWithAI(brief);
  }
);

app.post('/api/briefs/push-latest', async (request) => {
  const brief = await latestBrief(tenantOf(request));
  if (!brief) throw new AppError('No brief to push', 404, 'not_found');
  await pushBriefToTelegram(brief);
  return { ok: true, brief: await latestBrief(tenantOf(request)) };
});

app.get('/api/briefs/latest', async (request) => ({ brief: await latestBrief(tenantOf(request)) }));

app.get('/api/briefs/sources', async (request) => ({ sources: await listSources(tenantOf(request)) }));

app.post(
  '/api/briefs/sources',
  {
    schema: {
      body: {
        type: 'object',
        required: ['name', 'url'],
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          url: { type: 'string', minLength: 1, maxLength: 2000 },
          keywords: { type: 'string', maxLength: 300 },
          type: { type: 'string', enum: ['rss', 'url'] }
        }
      }
    }
  },
  async (request, reply) => {
    const body = request.body as {
      name: string;
      url: string;
      keywords?: string;
      type?: 'rss' | 'url';
    };
    const source = await createSource(tenantOf(request), body);
    return reply.code(201).send({ source });
  }
);

app.delete(
  '/api/briefs/sources/:id',
  {
    schema: {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', pattern: '^[0-9]+$' } }
      }
    }
  },
  async (request, reply) => {
    const ok = await deleteSource(
      tenantOf(request),
      Number((request.params as { id: string }).id)
    );
    if (!ok) return reply.code(404).send({ error: 'Source not found', code: 'not_found' });
    return { ok: true };
  }
);

app.get('/api/briefs/settings', async (request) => ({ settings: await getSettings(tenantOf(request)) }));

app.put(
  '/api/briefs/settings',
  {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          frequency: { type: 'string', enum: ['daily', 'twice'] },
          times: { type: 'array', items: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, maxItems: 2 },
          timezone: { type: 'string', maxLength: 64 },
          maxItems: { type: 'integer', minimum: 5, maximum: 20 },
          language: { type: 'string', maxLength: 16 },
          channels: { type: 'array', items: { type: 'string' }, maxItems: 5 }
        }
      }
    }
  },
  async (request) => ({
    settings: await saveSettings(tenantOf(request), request.body as Record<string, never>)
  })
);

app.post(
  '/api/tasks/:id/complete',
  {
    schema: {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string', pattern: '^[0-9]+$' } }
      }
    }
  },
  async (request, reply) => {
    const rawId = (request.params as { id: string }).id;
    if (!/^[0-9]+$/.test(rawId)) {
      return reply.code(400).send({ error: 'Task id must be numeric', code: 'validation_error' });
    }
    const id = Number(rawId);
    const task = await completeTask(tenantOf(request), id);
    if (!task) return reply.code(404).send({ error: 'Task not found', code: 'not_found' });
    return { task, summary: await summary(tenantOf(request)) };
  }
);

await app.listen({ port: config.port, host: '0.0.0.0' });
app.log.info(`OpsPilot web: http://localhost:${config.port}`);
startBriefScheduler();

if (config.telegramBotToken) {
  startBot(config.telegramBotToken).catch((error) => {
    app.log.error(error, 'Telegram bot failed to start');
  });
} else {
  app.log.info('TELEGRAM_BOT_TOKEN not set; web dashboard only');
}

/**
 * Close HTTP first, then the database pool, so in-flight requests can finish.
 * systemd sends SIGTERM on restart/deploy.
 */
async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Shutting down');
  await app.close();
  await pool.end();
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

import Fastify, { type FastifyError } from 'fastify';
import fastifyStatic from '@fastify/static';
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');
const tenantId = config.defaultTenantId;

const app = Fastify({ logger: true });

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

await app.register(fastifyStatic, {
  root: publicDir,
  prefix: '/'
});

app.get('/api/health', async () => ({ ok: true, name: 'opspilot', version: '0.1.0' }));

app.get('/api/summary', async () => summary(tenantId));

app.get('/api/ai/status', async () => ({
  enabled: config.aiEnabled,
  model: config.aiEnabled ? config.piModel : null
}));

app.get('/api/tasks', async (request) => {
  const query = request.query as { open?: string };
  const openOnly = query.open === 'true';
  return {
    tasks: await listTasks(tenantId, openOnly),
    summary: await summary(tenantId)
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
    const task = await createTask(tenantId, {
      title: body.title,
      assignee: body.assignee,
      dueAt: body.dueAt,
      source: 'web'
    });
    return { task, summary: await summary(tenantId) };
  }
);

app.post('/api/ai/weekly-review', async () => {
  if (config.aiWorkerUrl) {
    const response = await fetch(`${config.aiWorkerUrl.replace(/\/$/, '')}/weekly-review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.aiWorkerToken ? { Authorization: `Bearer ${config.aiWorkerToken}` } : {})
      },
      body: JSON.stringify({ tenantId })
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
  return generateWeeklyReview(tenantId);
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
    const task = await completeTask(tenantId, id);
    if (!task) return reply.code(404).send({ error: 'Task not found', code: 'not_found' });
    return { task, summary: await summary(tenantId) };
  }
);

await app.listen({ port: config.port, host: '0.0.0.0' });
app.log.info(`OpsPilot web: http://localhost:${config.port}`);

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

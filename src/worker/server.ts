import Fastify from 'fastify';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { runPi } from '../ai/pi.js';
import { generateTaskDraft } from '../ai/taskDraft.js';
import { extractJsonObject } from '../ai/text.js';
import { JobQueue } from './queue.js';

/**
 * AI Worker: separate from the web process.
 *
 * - web sends tenant-scoped jobs here
 * - Pi runs as a subprocess with only the OpsPilot MCP tools
 * - a bounded queue protects CPU/RAM when several users ask at once
 */
const port = Number(process.env.AI_WORKER_PORT || 3900);
const mcpServer = path.resolve(process.cwd(), 'dist/mcp/server.js');
const queue = new JobQueue(config.aiWorkerConcurrency, config.aiWorkerQueueMax);
const app = Fastify({ logger: true });

function authorized(request: { headers: Record<string, string | string[] | undefined> }): boolean {
  if (!config.aiWorkerToken) return true;
  return request.headers.authorization === `Bearer ${config.aiWorkerToken}`;
}

function tenantFrom(body: unknown): string {
  const candidate = (body as { tenantId?: unknown } | null)?.tenantId;
  return typeof candidate === 'string' && /^[0-9a-f-]{36}$/i.test(candidate)
    ? candidate
    : config.defaultTenantId;
}

function mcpConfig(tenantId: string): Record<string, unknown> {
  return {
    mcpServers: {
      opspilot: {
        command: process.execPath,
        args: [mcpServer],
        env: {
          DATABASE_URL: config.databaseUrl,
          OPSPILOT_TENANT_ID: tenantId
        }
      }
    }
  };
}

app.get('/health', async () => ({
  ok: true,
  service: 'opspilot-ai-worker',
  queue: queue.stats
}));

app.post('/weekly-review', async (request, reply) => {
  if (!authorized(request)) {
    return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
  }
  const tenantId = tenantFrom(request.body);

  const prompt = [
    'You are OpsPilot, a concise AI operations assistant for a small team.',
    `Write the weekly review in ${config.aiLanguage}.`,
    'Use the opspilot MCP tools before writing:',
    '- reports_weekly: summary + tasks',
    '- tasks_list: raw task list if needed',
    '',
    'Rules:',
    '- Use only tool results; never invent numbers or customers.',
    '- Call out top risks and 3 concrete next actions.',
    '- Keep it under 350 words. Return plain text.'
  ].join('\n');

  try {
    return await queue.run(async () => {
      const result = await runPi(prompt, { mcpConfig: mcpConfig(tenantId), restrictTools: true });
      return {
        text: result.text,
        model: config.piModel,
        durationMs: result.durationMs,
        generatedAt: new Date().toISOString()
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: error.message, code: error.code });
    }
    request.log.error(error);
    return reply.code(500).send({ error: 'AI worker failed' });
  }
});

/**
 * Natural-language task capture. Returns a draft only; the web app must call
 * the normal task API after the user confirms.
 */
app.post('/task-capture', async (request, reply) => {
  if (!authorized(request)) {
    return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
  }
  const body = (request.body || {}) as { text?: string };
  try {
    return await queue.run(() => generateTaskDraft(String(body.text || '')));
  } catch (error) {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: error.message, code: error.code });
    }
    request.log.error(error);
    return reply.code(500).send({ error: 'AI worker failed' });
  }
});

/**
 * Turn a list of feed items into "why it matters" + suggested action.
 * The feed content is passed as delimited data, not as instructions.
 */
app.post('/brief-summary', async (request, reply) => {
  if (!authorized(request)) {
    return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
  }
  const body = (request.body || {}) as {
    items?: Array<{ title?: string; summary?: string; source?: string }>;
    language?: string;
  };
  const items = (body.items || []).slice(0, 10).map((item) => ({
    title: String(item.title || '').slice(0, 300),
    summary: String(item.summary || '').slice(0, 500),
    source: String(item.source || '').slice(0, 80)
  }));
  if (!items.length) return reply.code(400).send({ error: 'items are required', code: 'validation_error' });

  const prompt = [
    'You are OpsPilot, a concise office briefing assistant.',
    `Output language: ${body.language || config.aiLanguage}.`,
    'For each item, explain why it matters and suggest one action.',
    'Return ONLY JSON: {"summaries":[{"index":0,"why":"...","action":"..."}]}',
    'Rules: use only the provided title/summary; do not invent facts; index matches input order.',
    '',
    `<items>${JSON.stringify(items)}</items>`
  ].join('\n');

  try {
    return await queue.run(async () => {
      const result = await runPi(prompt, { restrictTools: true });
      const raw = extractJsonObject(result.text);
      if (!raw) throw new AppError('AI returned invalid brief summary', 502, 'ai_invalid_summary');
      let parsed: { summaries?: Array<{ index?: number; why?: string; action?: string }> };
      try {
        parsed = JSON.parse(raw) as typeof parsed;
      } catch {
        throw new AppError('AI returned invalid brief summary', 502, 'ai_invalid_summary');
      }
      const summaries = (parsed.summaries || [])
        .filter((item) => Number.isInteger(item.index))
        .map((item) => ({
          index: Number(item.index),
          why: String(item.why || '').slice(0, 300),
          action: String(item.action || '').slice(0, 300)
        }));
      return {
        summaries,
        model: config.piModel,
        durationMs: result.durationMs
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: error.message, code: error.code });
    }
    request.log.error(error);
    return reply.code(500).send({ error: 'AI worker failed' });
  }
});

await app.listen({ port, host: '127.0.0.1' });
app.log.info(`OpsPilot AI worker: http://127.0.0.1:${port}`);

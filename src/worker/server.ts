import Fastify from 'fastify';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { runPi } from '../ai/pi.js';
import { generateTaskDraft } from '../ai/taskDraft.js';

/**
 * AI Worker: a separate process from the web server.
 *
 * The web process never spawns Pi. It sends a tenant-scoped job here. Pi gets
 * only the OpsPilot MCP server; built-in shell/file tools are disabled.
 */
const port = Number(process.env.AI_WORKER_PORT || 3900);
const mcpServer = path.resolve(process.cwd(), 'dist/mcp/server.js');
const app = Fastify({ logger: true });

app.get('/health', async () => ({ ok: true, service: 'opspilot-ai-worker' }));

app.post('/weekly-review', async (request, reply) => {
  if (config.aiWorkerToken) {
    const auth = request.headers.authorization;
    if (auth !== `Bearer ${config.aiWorkerToken}`) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
    }
  }

  const body = (request.body || {}) as { tenantId?: string };
  const tenantId =
    typeof body.tenantId === 'string' && /^[0-9a-f-]{36}$/i.test(body.tenantId)
      ? body.tenantId
      : config.defaultTenantId;

  const mcpConfig = {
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
    const result = await runPi(prompt, {
      mcpConfig,
      restrictTools: true
    });
    return {
      text: result.text,
      model: config.piModel,
      durationMs: result.durationMs,
      generatedAt: new Date().toISOString()
    };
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
  if (config.aiWorkerToken) {
    const auth = request.headers.authorization;
    if (auth !== `Bearer ${config.aiWorkerToken}`) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'unauthorized' });
    }
  }
  const body = (request.body || {}) as { text?: string };
  try {
    return await generateTaskDraft(String(body.text || ''));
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

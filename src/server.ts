import 'dotenv/config';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  completeTask,
  createTask,
  DEFAULT_TENANT_ID,
  initialize,
  listTasks,
  summary
} from './db.js';
import { startBot } from './bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 3000);

const app = Fastify({ logger: true });

await initialize();

await app.register(fastifyStatic, {
  root: path.join(root, 'public'),
  prefix: '/'
});

app.get('/api/health', async () => ({ ok: true, name: 'opspilot', version: '0.1.0' }));
app.get('/api/summary', async () => summary(DEFAULT_TENANT_ID));
app.get('/api/tasks', async (req) => {
  const openOnly = (req.query as { open?: string })?.open === 'true';
  return {
    tasks: await listTasks(DEFAULT_TENANT_ID, openOnly),
    summary: await summary(DEFAULT_TENANT_ID)
  };
});
app.post('/api/tasks', async (req, reply) => {
  const body = req.body as { title?: string; assignee?: string; dueAt?: string };
  if (!body?.title?.trim()) {
    return reply.code(400).send({ error: 'title is required' });
  }
  const task = await createTask(DEFAULT_TENANT_ID, {
    title: body.title,
    assignee: body.assignee,
    dueAt: body.dueAt,
    source: 'web'
  });
  return { task, summary: await summary(DEFAULT_TENANT_ID) };
});
app.post('/api/tasks/:id/complete', async (req, reply) => {
  const id = Number((req.params as { id: string }).id);
  if (!Number.isFinite(id)) return reply.code(400).send({ error: 'invalid id' });
  const task = await completeTask(DEFAULT_TENANT_ID, id);
  if (!task) return reply.code(404).send({ error: 'task not found' });
  return { task, summary: await summary(DEFAULT_TENANT_ID) };
});

await app.listen({ port, host: '0.0.0.0' });
app.log.info(`OpsPilot web: http://localhost:${port}`);

if (process.env.TELEGRAM_BOT_TOKEN) {
  startBot(process.env.TELEGRAM_BOT_TOKEN).catch((err) => {
    app.log.error(err, 'Telegram bot failed to start');
  });
} else {
  app.log.info('TELEGRAM_BOT_TOKEN not set; web dashboard only');
}

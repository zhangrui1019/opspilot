import 'dotenv/config';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

process.env.SEED_DEMO = 'false';

const {
  createTask,
  listTasks,
  completeTask,
  summary,
  ensureTenant,
  initialize,
  pool,
  withTenant
} = await import('./db.js');
const { ValidationError } = await import('./errors.js');

await initialize();

const tenantA = randomUUID();
const tenantB = randomUUID();
await ensureTenant(tenantA, 'Test A');
await ensureTenant(tenantB, 'Test B');

test('creates a task inside a tenant', async () => {
  const task = await createTask(tenantA, {
    title: 'Test task',
    assignee: 'Alex',
    dueAt: '2030-01-01T10:00:00.000Z'
  });
  assert.equal(task.title, 'Test task');
  assert.equal(task.tenantId, tenantA);
  assert.ok((await listTasks(tenantA)).some((t) => t.id === task.id));
});

test('completes a task and updates summary', async () => {
  const task = await createTask(tenantA, {
    title: 'Complete me',
    assignee: 'Sam',
    dueAt: '2030-01-01T10:00:00.000Z'
  });
  const done = await completeTask(tenantA, task.id);
  assert.equal(done?.status, 'done');
  const s = await summary(tenantA);
  assert.ok(s.done >= 1);
  assert.ok(s.total >= s.done);
});

test('tenant B cannot see tenant A tasks', async () => {
  const bTasks = await listTasks(tenantB);
  assert.equal(bTasks.length, 0);
  const leaked = await withTenant(tenantB, async (client) => {
    const { rows } = await client.query('SELECT * FROM tasks WHERE tenant_id = $1', [tenantA]);
    return rows;
  });
  assert.equal(leaked.length, 0);
});

test('rejects blank task titles', async () => {
  await assert.rejects(
    () => createTask(tenantA, { title: '   ' }),
    (error) => error instanceof ValidationError
  );
});

test('completing an already-done task is idempotent', async () => {
  const task = await createTask(tenantA, {
    title: 'Complete twice',
    dueAt: '2030-01-01T10:00:00.000Z'
  });
  const first = await completeTask(tenantA, task.id);
  const second = await completeTask(tenantA, task.id);
  assert.equal(first?.status, 'done');
  assert.equal(second?.status, 'done');
  assert.equal(first?.completedAt, second?.completedAt);
});

after(async () => {
  await pool.end();
});

import { ValidationError } from '../errors.js';
import type { Task, TaskSummary } from '../domain/task.js';
import { withTenant } from '../db/pool.js';

/**
 * Task repository. All functions are tenant-scoped; callers must pass a
 * tenant id resolved from the authenticated team context.
 */

export async function createTask(
  tenantId: string,
  input: { title: string; assignee?: string; dueAt?: string; source?: string }
): Promise<Task> {
  const title = input.title?.trim();
  if (!title) throw new ValidationError('title is required');

  const requestedDue = input.dueAt ? new Date(input.dueAt) : null;
  const dueAt =
    requestedDue && !Number.isNaN(requestedDue.getTime())
      ? requestedDue.toISOString()
      : defaultDueAt();

  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      `INSERT INTO tasks (tenant_id, title, assignee, due_at, source)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [tenantId, title, input.assignee?.trim() || 'Unassigned', dueAt, input.source || 'web']
    );
    return mapTask(rows[0]);
  });
}

export async function getTask(tenantId: string, id: number): Promise<Task | null> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query('SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      id
    ]);
    return rows[0] ? mapTask(rows[0]) : null;
  });
}

export async function listTasks(tenantId: string, openOnly = false): Promise<Task[]> {
  return withTenant(tenantId, async (client) => {
    const sql = openOnly
      ? "SELECT * FROM tasks WHERE tenant_id = $1 AND status = 'todo' ORDER BY due_at ASC, id ASC"
      : 'SELECT * FROM tasks WHERE tenant_id = $1 ORDER BY due_at ASC, id ASC';
    const { rows } = await client.query(sql, [tenantId]);
    return rows.map(mapTask);
  });
}

/**
 * Marks a task done. Idempotent: completing an already-done task returns the
 * current row instead of throwing.
 */
export async function completeTask(tenantId: string, id: number): Promise<Task | null> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      `UPDATE tasks
       SET status = 'done', completed_at = now()
       WHERE tenant_id = $1 AND id = $2 AND status = 'todo'
       RETURNING *`,
      [tenantId, id]
    );
    if (rows[0]) return mapTask(rows[0]);

    const current = await client.query('SELECT * FROM tasks WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      id
    ]);
    return current.rows[0] ? mapTask(current.rows[0]) : null;
  });
}

export async function summary(tenantId: string): Promise<TaskSummary> {
  const all = await listTasks(tenantId, false);
  const now = Date.now();
  const done = all.filter((t) => t.status === 'done').length;
  const overdue = all.filter((t) => t.status === 'todo' && new Date(t.dueAt).getTime() < now).length;
  const open = all.filter((t) => t.status === 'todo').length;

  const byAssignee = new Map<string, { assignee: string; total: number; done: number }>();
  for (const task of all) {
    const key = task.assignee || 'Unassigned';
    const row = byAssignee.get(key) || { assignee: key, total: 0, done: 0 };
    row.total += 1;
    if (task.status === 'done') row.done += 1;
    byAssignee.set(key, row);
  }

  return {
    total: all.length,
    done,
    overdue,
    open,
    completionRate: all.length ? Math.round((done / all.length) * 100) : 0,
    byAssignee: [...byAssignee.values()].sort((a, b) => b.total - a.total)
  };
}

export function defaultDueAt(): string {
  const d = new Date();
  d.setHours(18, 0, 0, 0);
  if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

function mapTask(row: Record<string, unknown>): Task {
  return {
    id: Number(row.id),
    tenantId: String(row.tenant_id),
    title: String(row.title),
    assignee: String(row.assignee || ''),
    dueAt: new Date(String(row.due_at)).toISOString(),
    status: row.status === 'done' ? 'done' : 'todo',
    source: String(row.source || 'web'),
    createdAt: new Date(String(row.created_at)).toISOString(),
    completedAt: row.completed_at ? new Date(String(row.completed_at)).toISOString() : null
  };
}

import crypto from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;

export const DEFAULT_TENANT_ID =
  process.env.DEFAULT_TENANT_ID || '00000000-0000-0000-0000-000000000001';

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL || 'postgres://opspilot:opspilot@localhost:5432/opspilot',
  max: 10
});

pool.on('error', (err) => {
  console.error('[pg] idle client error', err.message);
});

export type TaskStatus = 'todo' | 'done';

export interface Task {
  id: number;
  tenantId: string;
  title: string;
  assignee: string;
  dueAt: string;
  status: TaskStatus;
  source: string;
  createdAt: string;
  completedAt: string | null;
}

export interface Summary {
  total: number;
  done: number;
  overdue: number;
  open: number;
  completionRate: number;
  byAssignee: { assignee: string; total: number; done: number }[];
}

const schema = `
  CREATE TABLE IF NOT EXISTS tenants (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    slug text UNIQUE,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title text NOT NULL,
    assignee text NOT NULL DEFAULT '',
    due_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'todo',
    source text NOT NULL DEFAULT 'web',
    created_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_tenant_status_due
    ON tasks (tenant_id, status, due_at);
  CREATE INDEX IF NOT EXISTS idx_tasks_tenant_assignee
    ON tasks (tenant_id, assignee);

  CREATE TABLE IF NOT EXISTS files (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    task_id bigint,
    storage_key text NOT NULL,
    filename text NOT NULL,
    mime text,
    size_bytes bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_files_tenant_task ON files (tenant_id, task_id);

  ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
  ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON tasks;
  CREATE POLICY tenant_isolation ON tasks
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

  ALTER TABLE files ENABLE ROW LEVEL SECURITY;
  ALTER TABLE files FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON files;
  CREATE POLICY tenant_isolation ON files
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
`;

export async function initialize(): Promise<void> {
  await pool.query(schema);
  await ensureTenant(DEFAULT_TENANT_ID, 'Default team');
  if (process.env.SEED_DEMO === 'true') {
    await seedDemo();
  }
}

export async function ensureTenant(id: string, name: string): Promise<void> {
  await pool.query(
    `INSERT INTO tenants (id, name, slug)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING`,
    [id, name, id === DEFAULT_TENANT_ID ? 'default' : id]
  );
}

/**
 * Runs a callback inside a transaction with app.tenant_id set.
 * RLS on tasks/files only sees the selected tenant.
 */
export async function withTenant<T>(
  tenantId: string,
  fn: (client: pg.PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function createTask(
  tenantId: string,
  input: { title: string; assignee?: string; dueAt?: string; source?: string }
): Promise<Task> {
  const title = input.title?.trim();
  if (!title) throw new Error('title is required');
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

export async function summary(tenantId: string): Promise<Summary> {
  const all = await listTasks(tenantId, false);
  const now = Date.now();
  const done = all.filter((t) => t.status === 'done').length;
  const overdue = all.filter((t) => t.status === 'todo' && new Date(t.dueAt).getTime() < now).length;
  const open = all.filter((t) => t.status === 'todo').length;
  const byAssignee = new Map<string, { assignee: string; total: number; done: number }>();
  for (const t of all) {
    const key = t.assignee || 'Unassigned';
    const row = byAssignee.get(key) || { assignee: key, total: 0, done: 0 };
    row.total += 1;
    if (t.status === 'done') row.done += 1;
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

async function seedDemo(): Promise<void> {
  const existing = await listTasks(DEFAULT_TENANT_ID, false);
  if (existing.length > 0) return;

  const at = (dayOffset: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + dayOffset);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };

  await createTask(DEFAULT_TENANT_ID, {
    title: "Deep clean — Wang's apartment",
    assignee: 'Alex',
    dueAt: at(0, 14),
    source: 'demo'
  });
  await createTask(DEFAULT_TENANT_ID, {
    title: "AC install — Li's office",
    assignee: 'Sam',
    dueAt: at(0, 16),
    source: 'demo'
  });
  await createTask(DEFAULT_TENANT_ID, {
    title: "Send quote — Chen's new flat",
    assignee: 'Alex',
    dueAt: at(1, 11),
    source: 'demo'
  });
  await createTask(DEFAULT_TENANT_ID, {
    title: 'Follow up last week’s customer',
    assignee: 'Sam',
    dueAt: at(-1, 10),
    source: 'demo'
  });
  const done = await createTask(DEFAULT_TENANT_ID, {
    title: 'Weekly team sync',
    assignee: 'Alex',
    dueAt: at(-1, 9),
    source: 'demo'
  });
  await completeTask(DEFAULT_TENANT_ID, done.id);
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

export function randomTenantId(): string {
  return crypto.randomUUID();
}

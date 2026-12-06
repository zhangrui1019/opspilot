import { config } from '../config.js';
import { pool } from './pool.js';
import { completeTask, createTask, listTasks } from '../repositories/tasks.js';

/** The default tenant used by the single-team web UI until auth is added. */
export const DEFAULT_TENANT_ID = config.defaultTenantId;

/**
 * Schema is intentionally idempotent so a fresh container and an existing
 * database can run the same startup path. When schema changes become more
 * complex, move this into versioned SQL migrations.
 */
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

  -- Defense in depth: application queries also filter tenant_id, but RLS
  -- guarantees a forgotten WHERE clause cannot leak another team's rows.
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

/** Creates the schema, default tenant, and optional demo data on startup. */
export async function initialize(): Promise<void> {
  await pool.query(schema);
  await ensureTenant(DEFAULT_TENANT_ID, 'Default team');
  if (config.seedDemo) {
    await seedDemo();
  }
}

/** Idempotently creates a tenant record (used by tests and onboarding). */
export async function ensureTenant(id: string, name: string): Promise<void> {
  await pool.query(
    `INSERT INTO tenants (id, name, slug)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO NOTHING`,
    [id, name, id === DEFAULT_TENANT_ID ? 'default' : id]
  );
}

/**
 * Demo data exists so `docker compose up` shows a useful dashboard
 * immediately. Set SEED_DEMO=false for real deployments.
 */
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

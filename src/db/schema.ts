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

  CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY,
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS team_members (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'owner',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members (user_id);

  CREATE TABLE IF NOT EXISTS auth_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    current_tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions (expires_at);

  CREATE TABLE IF NOT EXISTS team_invites (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email text NOT NULL,
    role text NOT NULL DEFAULT 'member',
    token_hash text NOT NULL UNIQUE,
    invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    accepted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_team_invites_tenant ON team_invites (tenant_id, accepted_at);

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

  CREATE TABLE IF NOT EXISTS brief_sources (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    type text NOT NULL DEFAULT 'rss',
    name text NOT NULL,
    url text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    keywords text NOT NULL DEFAULT '',
    last_hash text,
    last_fetch_at timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_brief_sources_tenant ON brief_sources (tenant_id, active);
  ALTER TABLE brief_sources ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'rss';
  ALTER TABLE brief_sources ADD COLUMN IF NOT EXISTS last_hash text;

  CREATE TABLE IF NOT EXISTS brief_settings (
    tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    frequency text NOT NULL DEFAULT 'daily',
    times jsonb NOT NULL DEFAULT '["08:30"]'::jsonb,
    timezone text NOT NULL DEFAULT 'Asia/Shanghai',
    max_items integer NOT NULL DEFAULT 10,
    language text NOT NULL DEFAULT 'zh',
    channels jsonb NOT NULL DEFAULT '[]'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS brief_items (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source_id bigint REFERENCES brief_sources(id) ON DELETE CASCADE,
    guid text,
    title text NOT NULL,
    url text NOT NULL,
    published_at timestamptz,
    summary text,
    hash text NOT NULL,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, hash)
  );
  CREATE INDEX IF NOT EXISTS idx_brief_items_tenant_time ON brief_items (tenant_id, published_at DESC);

  CREATE TABLE IF NOT EXISTS briefs (
    id bigserial PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    slot text NOT NULL DEFAULT 'manual',
    brief_date date NOT NULL DEFAULT CURRENT_DATE,
    content_json jsonb NOT NULL,
    generated_at timestamptz NOT NULL DEFAULT now(),
    pushed_at timestamptz,
    push_error text,
    UNIQUE (tenant_id, brief_date, slot)
  );
  CREATE INDEX IF NOT EXISTS idx_briefs_tenant_time ON briefs (tenant_id, generated_at DESC);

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

  ALTER TABLE brief_sources ENABLE ROW LEVEL SECURITY;
  ALTER TABLE brief_sources FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON brief_sources;
  CREATE POLICY tenant_isolation ON brief_sources
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

  ALTER TABLE brief_settings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE brief_settings FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON brief_settings;
  CREATE POLICY tenant_isolation ON brief_settings
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

  ALTER TABLE brief_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE brief_items FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON brief_items;
  CREATE POLICY tenant_isolation ON brief_items
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

  ALTER TABLE briefs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE briefs FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON briefs;
  CREATE POLICY tenant_isolation ON briefs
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

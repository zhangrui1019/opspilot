/**
 * Public persistence facade.
 *
 * Keep imports from here stable (`../db.js`) while implementation lives in
 * focused modules:
 * - db/pool.ts        connection pool + tenant RLS context
 * - db/schema.ts      schema, default tenant, demo seed
 * - repositories/*    tenant-scoped data access
 * - domain/*          pure types with no database dependency
 */
export { pool, withTenant } from './db/pool.js';
export { DEFAULT_TENANT_ID, ensureTenant, initialize } from './db/schema.js';
export {
  completeTask,
  createTask,
  defaultDueAt,
  getTask,
  listTasks,
  summary
} from './repositories/tasks.js';
export type { Task, TaskStatus, TaskSummary } from './domain/task.js';

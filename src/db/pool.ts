import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

/**
 * One shared pool for the process. Every business query must go through
 * `withTenant`; never query tenant tables on a raw pool connection.
 */
export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10
});

pool.on('error', (err) => {
  console.error('[pg] idle client error', err.message);
});

/**
 * Runs `fn` in a transaction and sets the RLS context for that transaction.
 *
 * Why `set_config(..., true)` instead of `SET`:
 * - `true` means LOCAL, so the setting is reset when the transaction ends.
 * - This prevents a pooled connection from leaking tenant A's context into
 *   tenant B's next request.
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

import { ValidationError } from '../errors.js';
import { withTenant } from '../db/pool.js';
import { assertSafeHttpUrl, fetchFeed } from '../briefs/rss.js';
import { fetchWebPage } from '../briefs/web.js';
import type {
  Brief,
  BriefContent,
  BriefSettings,
  BriefSource
} from '../briefs/types.js';

const DEFAULT_SETTINGS: BriefSettings = {
  frequency: 'daily',
  times: ['08:30'],
  timezone: 'Asia/Shanghai',
  maxItems: 10,
  language: 'zh',
  channels: []
};

function mapSource(row: Record<string, unknown>): BriefSource {
  return {
    id: Number(row.id),
    tenantId: String(row.tenant_id),
    type: row.type === 'url' ? 'url' : 'rss',
    name: String(row.name),
    url: String(row.url),
    active: Boolean(row.active),
    keywords: String(row.keywords || ''),
    lastHash: row.last_hash ? String(row.last_hash) : null,
    lastFetchAt: row.last_fetch_at ? new Date(String(row.last_fetch_at)).toISOString() : null,
    lastError: row.last_error ? String(row.last_error) : null,
    createdAt: new Date(String(row.created_at)).toISOString()
  };
}

function mapBrief(row: Record<string, unknown>): Brief {
  const content = row.content_json as BriefContent;
  const rawDate = row.brief_date;
  const briefDate =
    content?.briefDate ||
    (rawDate instanceof Date
      ? rawDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
      : String(rawDate || '').slice(0, 10));
  return {
    id: Number(row.id),
    tenantId: String(row.tenant_id),
    slot: String(row.slot),
    briefDate,
    content,
    generatedAt: new Date(String(row.generated_at)).toISOString(),
    pushedAt: row.pushed_at ? new Date(String(row.pushed_at)).toISOString() : null,
    pushError: row.push_error ? String(row.push_error) : null
  };
}

export async function listSources(tenantId: string): Promise<BriefSource[]> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query('SELECT * FROM brief_sources WHERE tenant_id = $1 ORDER BY id', [
      tenantId
    ]);
    return rows.map(mapSource);
  });
}

export async function createSource(
  tenantId: string,
  input: { name: string; url: string; keywords?: string; type?: 'rss' | 'url' }
): Promise<BriefSource> {
  const name = input.name?.trim();
  if (!name) throw new ValidationError('name is required');
  const url = assertSafeHttpUrl(input.url?.trim()).toString();
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      `INSERT INTO brief_sources (tenant_id, name, url, keywords, type)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        tenantId,
        name.slice(0, 80),
        url,
        (input.keywords || '').slice(0, 300),
        input.type === 'url' ? 'url' : 'rss'
      ]
    );
    return mapSource(rows[0]);
  });
}

export async function deleteSource(tenantId: string, id: number): Promise<boolean> {
  return withTenant(tenantId, async (client) => {
    const result = await client.query('DELETE FROM brief_sources WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      id
    ]);
    return (result.rowCount || 0) > 0;
  });
}

export async function getSettings(tenantId: string): Promise<BriefSettings> {
  return withTenant(tenantId, async (client) => {
    await client.query(
      `INSERT INTO brief_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId]
    );
    const { rows } = await client.query('SELECT * FROM brief_settings WHERE tenant_id = $1', [tenantId]);
    const row = rows[0];
    return {
      frequency: row.frequency === 'twice' ? 'twice' : 'daily',
      times: Array.isArray(row.times) ? row.times.map(String) : DEFAULT_SETTINGS.times,
      timezone: String(row.timezone || DEFAULT_SETTINGS.timezone),
      maxItems: Number(row.max_items || DEFAULT_SETTINGS.maxItems),
      language: String(row.language || DEFAULT_SETTINGS.language),
      channels: Array.isArray(row.channels) ? row.channels.map(String) : []
    };
  });
}

export async function saveSettings(
  tenantId: string,
  input: Partial<BriefSettings>
): Promise<BriefSettings> {
  const current = await getSettings(tenantId);
  const frequency = input.frequency === 'twice' ? 'twice' : 'daily';
  const times = Array.isArray(input.times)
    ? input.times.filter((time) => /^\d{2}:\d{2}$/.test(time)).slice(0, 2)
    : current.times;
  if (times.length === 0) throw new ValidationError('at least one time is required');
  const maxItems = Math.max(5, Math.min(20, Number(input.maxItems || current.maxItems)));

  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      `UPDATE brief_settings
       SET frequency = $2, times = $3::jsonb, timezone = $4, max_items = $5,
           language = $6, channels = $7::jsonb, updated_at = now()
       WHERE tenant_id = $1 RETURNING *`,
      [
        tenantId,
        frequency,
        JSON.stringify(times),
        input.timezone || current.timezone,
        maxItems,
        input.language || current.language,
        JSON.stringify(input.channels || current.channels)
      ]
    );
    return {
      frequency: rows[0].frequency === 'twice' ? 'twice' : 'daily',
      times: rows[0].times,
      timezone: rows[0].timezone,
      maxItems: rows[0].max_items,
      language: rows[0].language,
      channels: rows[0].channels
    };
  });
}

export async function latestBrief(tenantId: string): Promise<Brief | null> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM briefs WHERE tenant_id = $1 ORDER BY generated_at DESC LIMIT 1',
      [tenantId]
    );
    return rows[0] ? mapBrief(rows[0]) : null;
  });
}

export async function briefExists(
  tenantId: string,
  briefDate: string,
  slot: string
): Promise<boolean> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      'SELECT 1 FROM briefs WHERE tenant_id = $1 AND brief_date = $2 AND slot = $3 LIMIT 1',
      [tenantId, briefDate, slot]
    );
    return rows.length > 0;
  });
}

export async function setBriefPushResult(
  tenantId: string,
  id: number,
  result: { pushed: boolean; error?: string }
): Promise<void> {
  await withTenant(tenantId, async (client) => {
    await client.query(
      `UPDATE briefs
       SET pushed_at = $3, push_error = $4
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, result.pushed ? new Date() : null, result.error?.slice(0, 500) || null]
    );
  });
}

export async function updateBriefContent(
  tenantId: string,
  id: number,
  content: BriefContent
): Promise<Brief> {
  return withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      `UPDATE briefs SET content_json = $3::jsonb, generated_at = generated_at
       WHERE tenant_id = $1 AND id = $2 RETURNING *`,
      [tenantId, id, JSON.stringify(content)]
    );
    return mapBrief(rows[0]);
  });
}

/**
 * Fetch every active source, dedupe items, and persist one brief.
 * A failing source does not fail the whole brief.
 */
export async function generateBrief(
  tenantId: string,
  slot = 'manual',
  briefDate = new Date().toISOString().slice(0, 10)
): Promise<Brief> {
  const sources = (await listSources(tenantId)).filter((source) => source.active);
  if (sources.length === 0) throw new ValidationError('Add at least one active source first');
  const settings = await getSettings(tenantId);

  const collected: Array<{
    title: string;
    url: string;
    source: string;
    summary: string;
    publishedAt: string | null;
    hash: string;
  }> = [];
  const sourceErrors: Array<{ source: string; error: string }> = [];

  for (const source of sources) {
    try {
      let items;
      let pageHash: string | null = null;
      if (source.type === 'url') {
        const page = await fetchWebPage(source);
        if (page.pageHash && page.pageHash === source.lastHash) {
          await withTenant(tenantId, (client) =>
            client.query(
              'UPDATE brief_sources SET last_fetch_at = now(), last_error = NULL WHERE tenant_id = $1 AND id = $2',
              [tenantId, source.id]
            )
          );
          continue;
        }
        items = page.items;
        pageHash = page.pageHash;
      } else {
        items = await fetchFeed(source);
      }
      for (const item of items) {
        collected.push({
          title: item.title,
          url: item.url,
          source: source.name,
          summary: item.summary,
          publishedAt: item.publishedAt,
          hash: item.hash
        });
      }
      await withTenant(tenantId, (client) =>
        client.query(
          `UPDATE brief_sources
           SET last_fetch_at = now(), last_error = NULL,
               last_hash = COALESCE($3, last_hash)
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, source.id, pageHash]
        )
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'fetch failed';
      sourceErrors.push({ source: source.name, error: message });
      await withTenant(tenantId, (client) =>
        client.query(
          'UPDATE brief_sources SET last_error = $3 WHERE tenant_id = $1 AND id = $2',
          [tenantId, source.id, message.slice(0, 500)]
        )
      );
    }
  }

  const seen = new Set<string>();
  const items = collected
    .filter((item) => {
      if (seen.has(item.hash)) return false;
      seen.add(item.hash);
      return true;
    })
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
    .slice(0, settings.maxItems);

  const content: BriefContent = {
    version: 1,
    briefDate,
    generatedAt: new Date().toISOString(),
    items,
    sourceErrors
  };

  return withTenant(tenantId, async (client) => {
    for (const item of items) {
      await client.query(
        `INSERT INTO brief_items (tenant_id, title, url, summary, published_at, hash)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, hash) DO NOTHING`,
        [tenantId, item.title, item.url, item.summary, item.publishedAt, item.hash]
      );
    }
    const { rows } = await client.query(
      `INSERT INTO briefs (tenant_id, slot, brief_date, content_json)
       VALUES ($1, $2, $3::date, $4::jsonb)
       ON CONFLICT (tenant_id, brief_date, slot)
       DO UPDATE SET content_json = EXCLUDED.content_json, generated_at = now()
       RETURNING *`,
      [tenantId, slot, briefDate, JSON.stringify(content)]
    );
    return mapBrief(rows[0]);
  });
}

import { config } from '../config.js';
import { updateBriefContent } from '../repositories/briefs.js';
import type { Brief, BriefContent } from './types.js';

interface Summary {
  index: number;
  why: string;
  action: string;
}

/**
 * Optional AI enrichment for a generated brief.
 *
 * Failure is non-fatal: the raw RSS brief is still useful, so generation and
 * scheduling continue when the worker/model is unavailable.
 */
export async function enrichBriefWithAI(brief: Brief): Promise<Brief> {
  if (!config.aiEnabled || !config.aiWorkerUrl || brief.content.items.length === 0) return brief;

  try {
    const response = await fetch(`${config.aiWorkerUrl.replace(/\/$/, '')}/brief-summary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.aiWorkerToken ? { Authorization: `Bearer ${config.aiWorkerToken}` } : {})
      },
      body: JSON.stringify({
        // Keep latency bounded: only the first five items are summarized.
        // The remaining items keep their RSS summaries.
        items: brief.content.items.slice(0, 5).map((item) => ({
          title: item.title,
          summary: item.summary,
          source: item.source
        })),
        language: config.aiLanguage
      }),
      signal: AbortSignal.timeout(120_000)
    });
    const payload = (await response.json().catch(() => ({}))) as {
      summaries?: Summary[];
      error?: string;
    };
    if (!response.ok) throw new Error(payload.error || 'AI summary failed');

    const byIndex = new Map((payload.summaries || []).map((item) => [item.index, item]));
    const content: BriefContent = {
      ...brief.content,
      items: brief.content.items.map((item, index) => {
        const extra = byIndex.get(index);
        return extra
          ? { ...item, why: extra.why || undefined, action: extra.action || undefined }
          : item;
      })
    };
    return await updateBriefContent(brief.tenantId, brief.id, content);
  } catch (error) {
    console.error('[brief] AI summary failed:', error instanceof Error ? error.message : error);
    return brief;
  }
}

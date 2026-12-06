import { AppError } from '../errors.js';
import { config } from '../config.js';
import { setBriefPushResult } from '../repositories/briefs.js';
import type { Brief } from './types.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Telegram message: short, linked, no full articles. */
export function formatBriefMessage(brief: Brief): string {
  const items = brief.content.items.slice(0, 5);
  const lines = [
    `<b>OpsPilot brief · ${escapeHtml(brief.briefDate)}</b>`,
    ''
  ];
  for (const [index, item] of items.entries()) {
    lines.push(
      `${index + 1}. <a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>`,
      `${escapeHtml(item.source)}${item.publishedAt ? ` · ${new Date(item.publishedAt).toLocaleString('en-GB')}` : ''}`
    );
    if (item.summary) lines.push(escapeHtml(item.summary.slice(0, 220)));
    lines.push('');
  }
  if (brief.content.sourceErrors.length) {
    lines.push(`⚠️ ${brief.content.sourceErrors.length} source(s) failed.`);
  }
  return lines.join('\n').slice(0, 4000);
}

export async function pushBriefToTelegram(brief: Brief): Promise<void> {
  if (!config.briefPushEnabled) {
    throw new AppError('Brief push is disabled', 503, 'push_disabled');
  }
  if (!config.telegramBotToken || !config.telegramChatId) {
    throw new AppError('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required', 503, 'push_not_configured');
  }

  const response = await fetch(
    `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.telegramChatId,
        text: formatBriefMessage(brief),
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(15_000)
    }
  );
  const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!response.ok || !payload.ok) {
    const message = payload.description || `Telegram HTTP ${response.status}`;
    await setBriefPushResult(brief.tenantId, brief.id, { pushed: false, error: message });
    throw new AppError(`Telegram push failed: ${message}`, 502, 'push_failed');
  }
  await setBriefPushResult(brief.tenantId, brief.id, { pushed: true });
}

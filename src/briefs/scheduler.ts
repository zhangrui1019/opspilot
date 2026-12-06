import { config } from '../config.js';
import type { BriefSettings } from './types.js';
import { briefExists, generateBrief, getSettings } from '../repositories/briefs.js';
import { pushBriefToTelegram } from './push.js';
import { enrichBriefWithAI } from './ai.js';

/** Current local date/time in a specific IANA timezone. */
export function localDateTime(now: Date, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '00';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`
  };
}

/** Which configured slot (if any) is due right now. */
export function dueSlot(now: Date, settings: BriefSettings): { slot: string; date: string } | null {
  const local = localDateTime(now, settings.timezone);
  const times = settings.frequency === 'twice' ? settings.times.slice(0, 2) : settings.times.slice(0, 1);
  const index = times.indexOf(local.time);
  if (index < 0) return null;
  return { slot: index === 0 ? 'am' : 'pm', date: local.date };
}

/**
 * Simple in-process scheduler. It checks once a minute and relies on the
 * `(tenant_id, brief_date, slot)` unique constraint for idempotency.
 * Only the default tenant is scheduled until auth/teams land.
 */
export function startBriefScheduler(): (() => void) | undefined {
  if (!config.briefSchedulerEnabled) return undefined;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const settings = await getSettings(config.defaultTenantId);
      const due = dueSlot(new Date(), settings);
      if (!due) return;
      if (await briefExists(config.defaultTenantId, due.date, due.slot)) return;
      const rawBrief = await generateBrief(config.defaultTenantId, due.slot, due.date);
      const brief = await enrichBriefWithAI(rawBrief);
      if (config.briefPushEnabled) {
        try {
          await pushBriefToTelegram(brief);
        } catch (error) {
          console.error('[brief] push failed:', error instanceof Error ? error.message : error);
        }
      }
      console.error(`[brief] generated ${due.slot} brief for ${due.date}`);
    } catch (error) {
      console.error('[brief] scheduler failed:', error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(tick, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

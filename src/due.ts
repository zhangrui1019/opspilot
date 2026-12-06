const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function dateAtClock(date: Date, text: string): string | undefined {
  const clock = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(text);
  if (!clock) return undefined;
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  const suffix = clock[3]?.toLowerCase();
  if (minute > 59 || (suffix ? hour < 1 || hour > 12 : hour > 23)) return undefined;
  if (suffix) hour = (hour % 12) + (suffix === 'pm' ? 12 : 0);
  date.setHours(hour, minute, 0, 0);
  return date.getHours() === hour && date.getMinutes() === minute ? date.toISOString() : undefined;
}

export function parseDue(raw?: string, now = new Date()): string | undefined {
  const text = raw?.trim();
  if (!text) return undefined;

  const relative = /^in\s+(\d+)\s+hours?$/i.exec(text);
  if (relative) {
    const due = new Date(now.getTime() + Number(relative[1]) * 3600000);
    return Number.isNaN(due.getTime()) ? undefined : due.toISOString();
  }

  const day = /^(today|tomorrow|next\s+([a-z]+))\s+(.+)$/i.exec(text);
  if (day) {
    const due = new Date(now);
    if (day[2]) {
      const weekday = weekdays.indexOf(day[2].toLowerCase());
      if (weekday < 0) return undefined;
      const daysAhead = (weekday - now.getDay() + 7) % 7 || 7;
      due.setDate(due.getDate() + daysAhead);
    } else if (day[1].toLowerCase() === 'tomorrow') {
      due.setDate(due.getDate() + 1);
    }
    return dateAtClock(due, day[3]);
  }

  const local = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})$/.exec(text);
  if (local) {
    const year = Number(local[1]);
    const month = Number(local[2]) - 1;
    const date = Number(local[3]);
    const due = new Date(now);
    due.setFullYear(year, month, date);
    if (due.getFullYear() !== year || due.getMonth() !== month || due.getDate() !== date) {
      return undefined;
    }
    return dateAtClock(due, local[4]);
  }

  const due = new Date(text);
  return Number.isNaN(due.getTime()) ? undefined : due.toISOString();
}

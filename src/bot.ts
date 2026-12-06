import { Bot } from 'grammy';
import { completeTask, createTask, listTasks, summary } from './db.js';
import { parseDue } from './due.js';

function fmtDate(value: string): string {
  const d = new Date(value);
  return d.toLocaleString('en-GB', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function taskLine(t: ReturnType<typeof listTasks>[number]): string {
  const mark = t.status === 'done' ? '✅' : new Date(t.dueAt).getTime() < Date.now() ? '🔴' : '•';
  return `${mark} #${t.id} ${t.title} — ${t.assignee} · ${fmtDate(t.dueAt)}`;
}

export async function startBot(token: string) {
  const bot = new Bot(token);

  bot.command('start', (ctx) =>
    ctx.reply(
      [
        '👋 OpsPilot is your self-hosted ops employee.',
        '',
        'Commands:',
        '/task Deep clean — Alex — tomorrow 3pm',
        '/today — what is due today / overdue',
        '/done 12 — mark task #12 done',
        '/weekly — this week at a glance',
        '',
        'No app for your team. Just chat.'
      ].join('\n')
    )
  );

  bot.command('task', async (ctx) => {
    const text = ctx.match?.trim();
    if (!text) return ctx.reply('Usage: /task Clean the office — Alex — tomorrow 3pm');
    const parts = text.split('—').map((s) => s.trim());
    const title = parts[0] || text;
    const assignee = parts[1] || ctx.from?.first_name || 'Unassigned';
    const dueAt = parseDue(parts[2]);
    const task = createTask({ title, assignee, dueAt, source: 'telegram' });
    return ctx.reply(`✅ Task #${task.id} created\n${taskLine(task)}`);
  });

  bot.command('today', async (ctx) => {
    const now = new Date();
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    const rows = listTasks(true).filter((t) => new Date(t.dueAt).getTime() <= end.getTime());
    if (!rows.length) return ctx.reply('🎉 Nothing due today. Good time to get ahead.');
    return ctx.reply(['📋 Today', '', ...rows.slice(0, 20).map(taskLine)].join('\n'));
  });

  bot.command('done', async (ctx) => {
    const id = Number(ctx.match?.trim());
    if (!Number.isFinite(id)) return ctx.reply('Usage: /done 12');
    const task = completeTask(id);
    if (!task) return ctx.reply(`Task #${id} not found.`);
    return ctx.reply(`✅ Done: ${task.title}`);
  });

  bot.command('weekly', async (ctx) => {
    const s = summary();
    const people = s.byAssignee
      .map((p) => `• ${p.assignee}: ${p.done}/${p.total}`)
      .join('\n');
    return ctx.reply(
      [
        '📊 This week',
        '',
        `Completion: ${s.completionRate}%`,
        `Done: ${s.done} / ${s.total}`,
        `Open: ${s.open} · Overdue: ${s.overdue}`,
        '',
        people || 'No tasks yet.'
      ].join('\n')
    );
  });

  bot.catch((err) => {
    console.error('[bot]', err.message);
  });

  await bot.start({
    onStart: (info) => console.log(`[bot] @${info.username} is running (polling)`)
  });
  return bot;
}

import { config } from '../config.js';
import type { Task } from '../domain/task.js';
import { listTasks, summary } from '../db.js';
import { runPi } from './pi.js';

/**
 * Prompt builder kept dependency-free so it can be unit tested without a model.
 * Task titles are untrusted data and are wrapped in a delimited block.
 */
export function buildWeeklyReviewPrompt(input: {
  summary: Awaited<ReturnType<typeof summary>>;
  tasks: Task[];
  language: string;
}): string {
  const { summary, tasks, language } = input;
  const taskLines = tasks
    .slice(0, 40)
    .map(
      (task) =>
        `- [${task.status}] ${task.title} | assignee=${task.assignee || 'Unassigned'} | due=${task.dueAt}`
    )
    .join('\n');

  return [
    'You are OpsPilot, a concise operations assistant for a small team.',
    'Write a weekly review draft for the team owner.',
    `Output language: ${language}.`,
    '',
    'Rules:',
    '- Use only the facts inside <tasks> and <stats>.',
    '- Do not invent numbers, customers, or commitments.',
    '- Mention the top risks and 3 concrete next actions.',
    '- Keep it under 350 words.',
    '- Return plain text, no markdown fences.',
    '',
    `<stats>${JSON.stringify(summary)}</stats>`,
    `<tasks>${taskLines || 'No tasks.'}</tasks>`
  ].join('\n');
}

export async function generateWeeklyReview(tenantId: string): Promise<{
  text: string;
  generatedAt: string;
  model: string;
  durationMs: number;
}> {
  const [stats, tasks] = await Promise.all([summary(tenantId), listTasks(tenantId, false)]);
  const prompt = buildWeeklyReviewPrompt({
    summary: stats,
    tasks,
    language: config.aiLanguage
  });
  const result = await runPi(prompt);
  return {
    text: sanitizeModelOutput(result.text),
    generatedAt: new Date().toISOString(),
    model: config.piModel,
    durationMs: result.durationMs
  };
}

/**
 * Local models sometimes emit channel/reasoning markers even in print mode.
 * Strip them so the dashboard only shows the user-facing answer.
 */
export function sanitizeModelOutput(text: string): string {
  return text
    .replace(/<\/?think>/gi, '')
    .replace(/<\|[^>]*\|>/g, '')
    .trim();
}

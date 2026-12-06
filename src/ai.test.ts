import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyReviewPrompt, sanitizeModelOutput } from './ai/weeklyReview.js';

test('weekly review prompt includes stats, tasks, and language', () => {
  const prompt = buildWeeklyReviewPrompt({
    language: 'en',
    summary: {
      total: 2,
      done: 1,
      overdue: 1,
      open: 1,
      completionRate: 50,
      byAssignee: []
    },
    tasks: [
      {
        id: 1,
        tenantId: 't1',
        title: 'Follow up customer',
        assignee: 'Alex',
        dueAt: '2030-01-01T00:00:00.000Z',
        status: 'todo',
        source: 'web',
        createdAt: '2029-01-01T00:00:00.000Z',
        completedAt: null
      }
    ]
  });

  assert.match(prompt, /Output language: en/);
  assert.match(prompt, /Follow up customer/);
  assert.match(prompt, /completionRate/);
  assert.match(prompt, /<tasks>/);
});

test('strips model reasoning tags from user-facing output', () => {
  assert.equal(sanitizeModelOutput('</think>Done.'), 'Done.');
});

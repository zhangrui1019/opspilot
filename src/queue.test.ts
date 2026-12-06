import test from 'node:test';
import assert from 'node:assert/strict';
import { JobQueue } from './worker/queue.js';
import { AppError } from './errors.js';

test('queue runs jobs with a concurrency limit', async () => {
  const queue = new JobQueue(1, 2);
  let release!: () => void;
  const first = queue.run(
    () =>
      new Promise<number>((resolve) => {
        release = () => resolve(1);
      })
  );
  const second = queue.run(async () => 2);

  assert.deepEqual(queue.stats, { active: 1, pending: 1, concurrency: 1, maxQueued: 2 });
  release();
  assert.equal(await first, 1);
  assert.equal(await second, 2);
  assert.equal(queue.stats.active, 0);
});

test('queue rejects when full', async () => {
  const queue = new JobQueue(1, 1);
  let release!: () => void;
  const first = queue.run(
    () =>
      new Promise<number>((resolve) => {
        release = () => resolve(1);
      })
  );
  const second = queue.run(async () => 2);

  await assert.rejects(() => queue.run(async () => 3), (error) => error instanceof AppError);

  release();
  await first;
  await second;
});

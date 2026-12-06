import { AppError } from '../errors.js';

interface PendingJob {
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/**
 * Small in-memory job queue for AI work.
 *
 * Why: every job can spawn a Pi process and call a slow model. Unbounded
 * concurrency will exhaust memory/CPU. A single worker with a bounded queue is
 * enough for a self-hosted small team; replace with Redis/BullMQ when scaling.
 */
export class JobQueue {
  private active = 0;
  private readonly pending: PendingJob[] = [];

  constructor(
    private readonly concurrency = 1,
    private readonly maxQueued = 10
  ) {}

  get stats() {
    return {
      active: this.active,
      pending: this.pending.length,
      concurrency: this.concurrency,
      maxQueued: this.maxQueued
    };
  }

  run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.concurrency && this.pending.length === 0) {
      return this.execute(task);
    }
    if (this.pending.length >= this.maxQueued) {
      return Promise.reject(new AppError('AI queue is full, try again later', 429, 'queue_full'));
    }
    return new Promise<T>((resolve, reject) => {
      this.pending.push({
        run: task as () => Promise<unknown>,
        resolve: resolve as (value: unknown) => void,
        reject
      });
    });
  }

  private async execute<T>(task: () => Promise<T>): Promise<T> {
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.drain();
    }
  }

  private drain(): void {
    while (this.active < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      this.active += 1;
      next
        .run()
        .then(next.resolve, next.reject)
        .finally(() => {
          this.active -= 1;
          this.drain();
        });
    }
  }
}

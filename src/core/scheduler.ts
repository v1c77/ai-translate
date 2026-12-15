interface QueuedTask<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

export class RequestScheduler {
  private activeCount = 0;
  private lastStartMs = 0;
  private readonly queue: Array<QueuedTask<unknown>> = [];
  private readonly inflight = new Map<string, Promise<unknown>>();
  private concurrency: number;
  private gapDelayMs: number;

  constructor(concurrency = 4, gapDelayMs = 20) {
    this.concurrency = Math.max(1, concurrency);
    this.gapDelayMs = Math.max(0, gapDelayMs);
  }

  updateLimits(concurrency: number, gapDelayMs: number): void {
    this.concurrency = Math.max(1, concurrency);
    this.gapDelayMs = Math.max(0, gapDelayMs);
    this.drain();
  }

  schedule<T>(dedupKey: string | undefined, task: () => Promise<T>): Promise<T> {
    if (dedupKey) {
      const existing = this.inflight.get(dedupKey) as Promise<T> | undefined;
      if (existing) {
        return existing;
      }
    }

    const promise = new Promise<T>((resolve, reject) => {
      this.queue.push({
        run: task,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.drain();
    });

    if (dedupKey) {
      this.inflight.set(dedupKey, promise);
      promise.finally(() => {
        if (this.inflight.get(dedupKey) === promise) {
          this.inflight.delete(dedupKey);
        }
      });
    }

    return promise;
  }

  private drain(): void {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const now = Date.now();
      const waitMs = Math.max(0, this.lastStartMs + this.gapDelayMs - now);
      if (waitMs > 0) {
        setTimeout(() => this.drain(), waitMs);
        return;
      }

      const next = this.queue.shift();
      if (!next) {
        return;
      }

      this.activeCount++;
      this.lastStartMs = Date.now();

      next
        .run()
        .then((result) => next.resolve(result))
        .catch((err) => next.reject(err))
        .finally(() => {
          this.activeCount--;
          this.drain();
        });
    }
  }
}

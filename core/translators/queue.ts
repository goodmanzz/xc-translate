interface QueueEntry<T> {
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

/**
 * Bounded concurrency task queue limiting parallel network requests.
 */
export class ConcurrencyQueue {
  private readonly maxConcurrent: number;
  private readonly pending: Array<QueueEntry<unknown>> = [];
  private activeCount = 0;

  constructor(maxConcurrent = 3) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({
        task,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.pump();
    });
  }

  private pump(): void {
    while (this.activeCount < this.maxConcurrent && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) {
        break;
      }

      this.activeCount += 1;
      void next
        .task()
        .then((result) => next.resolve(result))
        .catch((error) => next.reject(error))
        .finally(() => {
          this.activeCount -= 1;
          this.pump();
        });
    }
  }
}

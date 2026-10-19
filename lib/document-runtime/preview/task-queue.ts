type QueuedTask = { priority: number; start: () => void }

export function previewCancelled() {
  return new DOMException("Preview cancelled", "AbortError")
}

/** Stop waiting without leaving abort listeners or unhandled late rejections. */
export function withPreviewAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(previewCancelled())
    signal.addEventListener("abort", cancel, { once: true })
    if (signal.aborted) cancel()
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel))
  })
}

/** Small, abortable queue; a cancelled queued thumbnail never opens a document. */
export class PreviewTaskQueue {
  private active = 0
  private pending: QueuedTask[] = []
  private readonly concurrency: number

  constructor(concurrency = 1) {
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("Preview concurrency must be a positive integer.")
    this.concurrency = concurrency
  }

  run<T>(work: () => Promise<T>, signal: AbortSignal, priority = 0): Promise<T> {
    if (signal.aborted) return Promise.reject(previewCancelled())
    return new Promise<T>((resolve, reject) => {
      const cancel = () => {
        this.pending = this.pending.filter((item) => item !== entry)
        reject(previewCancelled())
      }
      const entry: QueuedTask = {
        priority,
        start: () => {
          signal.removeEventListener("abort", cancel)
          if (signal.aborted) { reject(previewCancelled()); return }
          this.active++
          Promise.resolve().then(work).then(resolve, reject).finally(() => { this.active--; this.drain() })
        },
      }
      signal.addEventListener("abort", cancel, { once: true })
      this.pending.push(entry)
      this.pending.sort((first, second) => first.priority - second.priority)
      this.drain()
    })
  }

  private drain() {
    while (this.active < this.concurrency && this.pending.length) this.pending.shift()!.start()
  }
}

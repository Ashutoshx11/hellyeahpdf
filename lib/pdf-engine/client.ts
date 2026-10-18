import type { PageSize, PageText, WorkerRequest, WorkerResponse } from "./protocol";

export interface OpenedSource {
  sourceId: string;
  pages: PageSize[];
}

interface CachedBitmap {
  bitmap: ImageBitmap;
  scale: number;
  bytes: number;
  lastUsed: number;
}

interface RenderJob {
  sourceId: string;
  pageIndex: number;
  scale: number;
}

const MAX_CACHE_BYTES = 384 * 1024 * 1024;
const MAX_CONCURRENT_RENDERS = 2;
export const MIN_RENDER_SCALE = 0.25;
const MAX_RENDER_SCALE = 4;
const MAX_BITMAP_SIDE = 4096;

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

async function hashBytes(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest.slice(0, 12)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const pageKey = (sourceId: string, pageIndex: number) => `${sourceId}:${pageIndex}`;

/** Picks a power-of-two render scale for a page drawn at `screenScale` device pixels per PDF point. */
export function pickRenderScale(page: PageSize, screenScale: number) {
  let scale = MIN_RENDER_SCALE;
  while (scale < screenScale && scale < MAX_RENDER_SCALE) scale *= 2;
  while (scale > MIN_RENDER_SCALE && Math.max(page.width, page.height) * scale > MAX_BITMAP_SIDE) scale /= 2;
  return scale;
}

export class PdfEngine {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: WorkerResponse) => void; reject: (e: Error & { code?: number }) => void }>();
  private sources = new Map<string, PageSize[]>();
  private sourceBytes = new Map<string, ArrayBuffer>();
  private cache = new Map<string, Map<number, CachedBitmap>>();
  private cacheBytes = 0;
  private queue = new Map<string, RenderJob>();
  private inflight = new Set<string>();
  private failed = new Set<string>();
  private listeners = new Set<() => void>();
  private texts = new Map<string, Promise<PageText>>();

  constructor() {
    this.worker = new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const entry = this.pending.get(response.id);
      if (!entry) return;
      this.pending.delete(response.id);
      if (response.type === "error") {
        entry.reject(Object.assign(new Error(response.message), { code: response.code }));
      } else {
        entry.resolve(response);
      }
    };
  }

  private call(request: DistributiveOmit<WorkerRequest, "id">, transfer: Transferable[] = []) {
    const id = this.nextId++;
    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...request, id } as WorkerRequest, transfer);
    });
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  async open(bytes: ArrayBuffer, password?: string): Promise<OpenedSource> {
    const sourceId = await hashBytes(bytes);
    const known = this.sources.get(sourceId);
    if (known) return { sourceId, pages: known };

    const copy = bytes.slice(0);
    const response = await this.call({ type: "open", sourceId, bytes: copy, password }, [copy]);
    if (response.type !== "opened") throw new Error("Unexpected engine response");
    this.sources.set(sourceId, response.pages);
    this.sourceBytes.set(sourceId, bytes);
    return { sourceId, pages: response.pages };
  }

  getSourceBytes(sourceId: string) {
    return this.sourceBytes.get(sourceId) ?? null;
  }

  /** Best bitmap currently cached for a page: the requested scale, else the closest one available. */
  getBitmap(sourceId: string, pageIndex: number, scale: number): ImageBitmap | null {
    const entries = this.cache.get(pageKey(sourceId, pageIndex));
    if (!entries || entries.size === 0) return null;
    let best: CachedBitmap | null = entries.get(scale) ?? null;
    if (!best) {
      for (const entry of entries.values()) {
        if (!best || Math.abs(Math.log2(entry.scale / scale)) < Math.abs(Math.log2(best.scale / scale))) best = entry;
      }
    }
    if (best) best.lastUsed = performance.now();
    return best?.bitmap ?? null;
  }

  /** One-off render outside the cache, e.g. for flattening a page on export. The caller owns the bitmap. */
  async renderOnce(sourceId: string, pageIndex: number, scale: number): Promise<ImageBitmap> {
    const response = await this.call({ type: "render", sourceId, pageIndex, scale });
    if (response.type !== "rendered") throw new Error("Unexpected engine response");
    return response.bitmap;
  }

  /** A page's characters and their boxes; cached, since the text of a source never changes. */
  getText(sourceId: string, pageIndex: number): Promise<PageText> {
    const key = pageKey(sourceId, pageIndex);
    let text = this.texts.get(key);
    if (!text) {
      text = this.call({ type: "text", sourceId, pageIndex }).then((response) => {
        if (response.type !== "text") throw new Error("Unexpected engine response");
        return { text: response.text, boxes: response.boxes };
      });
      text.catch(() => this.texts.delete(key));
      this.texts.set(key, text);
    }
    return text;
  }

  hasBitmap(sourceId: string, pageIndex: number, scale: number) {
    return this.cache.get(pageKey(sourceId, pageIndex))?.has(scale) ?? false;
  }

  /** Replaces the render queue with what the viewport needs right now, in priority order. */
  setWanted(jobs: RenderJob[]) {
    this.queue.clear();
    for (const job of jobs) {
      const key = `${pageKey(job.sourceId, job.pageIndex)}@${job.scale}`;
      if (this.inflight.has(key) || this.failed.has(key) || this.hasBitmap(job.sourceId, job.pageIndex, job.scale)) continue;
      this.queue.set(key, job);
    }
    this.pump();
  }

  private pump() {
    while (this.inflight.size < MAX_CONCURRENT_RENDERS && this.queue.size > 0) {
      const [key, job] = this.queue.entries().next().value as [string, RenderJob];
      this.queue.delete(key);
      this.inflight.add(key);
      this.call({ type: "render", sourceId: job.sourceId, pageIndex: job.pageIndex, scale: job.scale })
        .then((response) => {
          if (response.type === "rendered") this.store(job, response.bitmap);
        })
        .catch(() => this.failed.add(key))
        .finally(() => {
          this.inflight.delete(key);
          this.notify();
          this.pump();
        });
    }
  }

  private store(job: RenderJob, bitmap: ImageBitmap) {
    const key = pageKey(job.sourceId, job.pageIndex);
    let entries = this.cache.get(key);
    if (!entries) {
      entries = new Map();
      this.cache.set(key, entries);
    }
    const bytes = bitmap.width * bitmap.height * 4;
    entries.get(job.scale)?.bitmap.close();
    entries.set(job.scale, { bitmap, scale: job.scale, bytes, lastUsed: performance.now() });
    this.cacheBytes += bytes;
    this.evict();
  }

  private evict() {
    if (this.cacheBytes <= MAX_CACHE_BYTES) return;
    const all: { key: string; entry: CachedBitmap }[] = [];
    for (const [key, entries] of this.cache) {
      for (const entry of entries.values()) {
        // Thumbnails are cheap and keep zoomed-out views from flashing blank.
        if (entry.scale > MIN_RENDER_SCALE) all.push({ key, entry });
      }
    }
    all.sort((a, b) => a.entry.lastUsed - b.entry.lastUsed);
    for (const { key, entry } of all) {
      if (this.cacheBytes <= MAX_CACHE_BYTES * 0.8) break;
      entry.bitmap.close();
      this.cache.get(key)?.delete(entry.scale);
      this.cacheBytes -= entry.bytes;
    }
  }

  dispose() {
    this.worker.terminate();
    for (const entries of this.cache.values()) entries.forEach((entry) => entry.bitmap.close());
    this.cache.clear();
    this.listeners.clear();
  }
}

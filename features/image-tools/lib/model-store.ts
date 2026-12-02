/**
 * Downloads the AI tools' models and runtime once and keeps them in this browser's Cache Storage, so later
 * visits start instantly and work offline. Files are fetched without cookies or referrer, checked against
 * their size and SHA-256, and only then saved. Images never pass through here.
 */

import type { RemoteFile } from "../model/ai-models.ts"

const CACHE = "hellyeah-ai-v1"

export class DownloadCancelled extends Error {
  constructor() {
    super("Download cancelled")
    this.name = "DownloadCancelled"
  }
}

/** Without Cache Storage (some private windows), files are kept for this visit only. */
const memory = new Map<string, Blob>()

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE)
  } catch {
    return null
  }
}

/** Whether downloads survive this visit. */
export async function canKeepFiles() {
  return (await openCache()) !== null
}

/** Which of these files still need downloading. */
export async function missingFiles(files: RemoteFile[]): Promise<RemoteFile[]> {
  const cache = await openCache()
  const missing: RemoteFile[] = []
  for (const file of files) {
    if (memory.has(file.url)) continue
    const found = await cache?.match(file.url)
    if (!found || Number(found.headers.get("content-length")) !== file.bytes) missing.push(file)
  }
  return missing
}

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/**
 * Downloads files one after another, reporting bytes across all of them. Rejects with DownloadCancelled when
 * `signal` aborts; nothing half-downloaded is ever saved.
 */
export async function downloadFiles(files: RemoteFile[], onProgress: (loaded: number, total: number) => void, signal: AbortSignal) {
  const total = files.reduce((sum, file) => sum + file.bytes, 0)
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  if (estimate?.quota !== undefined && estimate.usage !== undefined && estimate.quota - estimate.usage < total * 1.1) {
    throw new Error(`This browser has only ${Math.floor((estimate.quota - estimate.usage) / 1e6)} MB of storage left for this site; the download needs ${Math.ceil(total / 1e6)} MB. Free some space and try again.`)
  }
  const cache = await openCache()
  let done = 0
  onProgress(0, total)
  for (const file of files) {
    let response: Response
    try {
      response = await fetch(file.url, { signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" })
    } catch (error) {
      if (signal.aborted) throw new DownloadCancelled()
      throw new Error(navigator.onLine === false ? "You’re offline. Connect to the internet to download the model once." : `The download couldn’t start (${error instanceof Error ? error.message : "network error"}). Check your connection and try again.`)
    }
    if (!response.ok || !response.body) throw new Error(`The download failed (HTTP ${response.status}). Try again later.`)
    const reader = response.body.getReader()
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let loaded = 0
    try {
      for (;;) {
        const { done: finished, value } = await reader.read()
        if (finished) break
        chunks.push(value)
        loaded += value.byteLength
        onProgress(done + Math.min(loaded, file.bytes), total)
      }
    } catch (error) {
      if (signal.aborted) throw new DownloadCancelled()
      throw new Error(`The download was interrupted (${error instanceof Error ? error.message : "network error"}). Try again.`)
    }
    const blob = new Blob(chunks, { type: "application/octet-stream" })
    chunks.length = 0
    if (blob.size !== file.bytes) throw new Error(`The download was incomplete (${blob.size} of ${file.bytes} bytes). Try again.`)
    if (file.sha256 && (await sha256(blob)) !== file.sha256) throw new Error("The downloaded file didn’t match its checksum, so it wasn’t used. Try again.")
    if (signal.aborted) throw new DownloadCancelled()
    if (cache) {
      await cache.put(file.url, new Response(blob, { headers: { "content-type": "application/octet-stream", "content-length": String(blob.size) } })).catch(() => {
        throw new Error("The browser couldn’t save the model (storage may be full). Free some space and try again.")
      })
    } else {
      memory.set(file.url, blob)
    }
    done += file.bytes
    onProgress(done, total)
  }
}

/** A saved file's bytes. */
export async function readFile(file: RemoteFile): Promise<ArrayBuffer> {
  const kept = memory.get(file.url)
  if (kept) return kept.arrayBuffer()
  const found = await (await openCache())?.match(file.url)
  if (!found) throw new Error("The model isn’t on this device any more. Download it again.")
  return found.arrayBuffer()
}

export async function removeFiles(urls: string[]) {
  const cache = await openCache()
  for (const url of urls) {
    memory.delete(url)
    await cache?.delete(url)
  }
}

/** Deletes saved files no current tool uses, such as an older model or runtime version. */
export async function pruneFiles(keep: string[]) {
  const cache = await openCache()
  if (!cache) return
  const wanted = new Set(keep)
  for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request)
}

/** Whether a file is saved, without reading it. */
export async function hasFile(url: string) {
  return memory.has(url) || Boolean(await (await openCache())?.match(url))
}

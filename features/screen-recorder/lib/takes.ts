/**
 * Crash safety for a recording in progress: MediaRecorder hands over a piece every second and each piece is written
 * to this browser's IndexedDB at once, so a crash, a closed tab or a reload mid-take leaves everything recorded up
 * to the last second. The next visit offers to recover it. A finished take is deleted from here (it then lives in
 * the project's autosave). Nothing leaves the device.
 */

import type { SourceKind } from "../model/project.ts"

const DB_NAME = "hell-yeah-screen-takes"
const TAKES = "takes"
const CHUNKS = "chunks"

export type TakeMeta = { id: string; startedAt: number; types: Partial<Record<SourceKind, string>>; offsets: Partial<Record<SourceKind, number>> }
export type RecoveredTake = { meta: TakeMeta; blobs: Partial<Record<SourceKind, Blob>>; bytes: number }

let database: Promise<IDBDatabase> | null = null

function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(TAKES)
      request.result.createObjectStore(CHUNKS)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.catch(() => { database = null })
  return database
}

function done(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const chunkKey = (take: string, track: SourceKind, seq: number) => `${take}:${track}:${String(seq).padStart(7, "0")}`

export async function beginTake(meta: TakeMeta) {
  const db = await open()
  const transaction = db.transaction(TAKES, "readwrite")
  transaction.objectStore(TAKES).put(meta, meta.id)
  await done(transaction)
}

export async function updateTake(meta: TakeMeta) {
  return beginTake(meta)
}

export async function appendChunk(take: string, track: SourceKind, seq: number, blob: Blob) {
  const db = await open()
  const transaction = db.transaction(CHUNKS, "readwrite")
  transaction.objectStore(CHUNKS).put(blob, chunkKey(take, track, seq))
  await done(transaction)
}

/** Forgets a take and its pieces. */
export async function discardTake(id: string) {
  const db = await open()
  const transaction = db.transaction([TAKES, CHUNKS], "readwrite")
  transaction.objectStore(TAKES).delete(id)
  transaction.objectStore(CHUNKS).delete(IDBKeyRange.bound(`${id}:`, `${id}:￿`))
  await done(transaction)
}

/** Takes that were never finished (the page closed or crashed while recording), newest first. */
export async function unfinishedTakes(): Promise<RecoveredTake[]> {
  try {
    const db = await open()
    const transaction = db.transaction([TAKES, CHUNKS], "readonly")
    const metas = (await result(transaction.objectStore(TAKES).getAll())) as TakeMeta[]
    const found: RecoveredTake[] = []
    for (const meta of metas) {
      const range = IDBKeyRange.bound(`${meta.id}:`, `${meta.id}:￿`)
      const keys = (await result(transaction.objectStore(CHUNKS).getAllKeys(range))).map(String)
      const values = (await result(transaction.objectStore(CHUNKS).getAll(range))) as Blob[]
      const parts: Partial<Record<SourceKind, Blob[]>> = {}
      keys.forEach((key, index) => {
        const track = key.split(":")[1] as SourceKind
        ;(parts[track] ??= []).push(values[index])
      })
      const blobs: Partial<Record<SourceKind, Blob>> = {}
      let bytes = 0
      for (const [track, list] of Object.entries(parts) as [SourceKind, Blob[]][]) {
        blobs[track] = new Blob(list, { type: meta.types[track] ?? "video/webm" })
        bytes += blobs[track]!.size
      }
      if (blobs.screen?.size) found.push({ meta, blobs, bytes })
    }
    return found.sort((a, b) => b.meta.startedAt - a.meta.startedAt)
  } catch {
    return []
  }
}

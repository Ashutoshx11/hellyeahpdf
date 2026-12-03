/**
 * Recordings: projects saved in this browser's IndexedDB (`hell-yeah-screen-library`) to come back to, each with
 * its files, its size, when it was saved and a thumbnail. Files several projects share are stored once and deleted
 * with the last project that uses them. Nothing leaves the device.
 */

import { parseDocument } from "../model/parse"
import { assetIds, type ScreenProject } from "../model/project"
import { programDuration, segments } from "../model/timeline"
import { clipsOf } from "../model/takes"

const DB_NAME = "hell-yeah-screen-library"
const PROJECTS = "projects"
const ASSETS = "assets"

export type SavedProject = { id: string; name: string; savedAt: number; bytes: number; duration: number; takes: number; thumbnail: Blob | null }
type Stored = SavedProject & { doc: ScreenProject; assets: string[] }

let database: Promise<IDBDatabase> | null = null

function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROJECTS)
      request.result.createObjectStore(ASSETS)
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

/** Saved projects, newest first (without their files). */
export async function listProjects(): Promise<SavedProject[]> {
  const db = await open()
  const all = (await result(db.transaction(PROJECTS, "readonly").objectStore(PROJECTS).getAll())) as Stored[]
  return all.map(({ doc: _doc, assets: _assets, ...meta }) => meta).sort((a, b) => b.savedAt - a.savedAt)
}

/** Saves the project under `id` (a new entry, or replacing the one with that id) with its files. */
export async function saveProject(id: string, doc: ScreenProject, blobs: Map<string, Blob>, thumbnail: Blob | null) {
  const ids = assetIds(doc)
  const missing = ids.filter((asset) => !blobs.has(asset))
  if (missing.length) throw new Error("A file of this project is missing, so it couldn’t be saved.")
  const db = await open()
  const stored = new Set((await result(db.transaction(ASSETS, "readonly").objectStore(ASSETS).getAllKeys())).map(String))
  const previous = (await result(db.transaction(PROJECTS, "readonly").objectStore(PROJECTS).get(id))) as Stored | undefined
  const transaction = db.transaction([PROJECTS, ASSETS], "readwrite")
  const assets = transaction.objectStore(ASSETS)
  for (const asset of ids) if (!stored.has(asset)) assets.put(blobs.get(asset)!, asset)
  const entry: Stored = {
    id, name: doc.name, savedAt: Date.now(), thumbnail,
    bytes: ids.reduce((sum, asset) => sum + (blobs.get(asset)?.size ?? 0), 0),
    duration: programDuration(segments(doc)),
    takes: clipsOf(doc).filter((clip) => clip.kind === "take").length,
    doc, assets: ids,
  }
  transaction.objectStore(PROJECTS).put(entry, id)
  await done(transaction)
  if (previous) await dropUnused(previous.assets)
}

export async function loadProject(id: string): Promise<{ doc: ScreenProject; blobs: Map<string, Blob> }> {
  const db = await open()
  const transaction = db.transaction([PROJECTS, ASSETS], "readonly")
  const entry = (await result(transaction.objectStore(PROJECTS).get(id))) as Stored | undefined
  if (!entry) throw new Error("That recording isn’t here any more.")
  const doc = parseDocument(entry.doc)
  const blobs = new Map<string, Blob>()
  for (const asset of assetIds(doc)) {
    const blob = await result(transaction.objectStore(ASSETS).get(asset))
    if (!(blob instanceof Blob)) throw new Error(`A file of “${entry.name}” is missing from this browser’s storage.`)
    blobs.set(asset, blob)
  }
  return { doc, blobs }
}

export async function deleteProject(id: string) {
  const db = await open()
  const entry = (await result(db.transaction(PROJECTS, "readonly").objectStore(PROJECTS).get(id))) as Stored | undefined
  const transaction = db.transaction(PROJECTS, "readwrite")
  transaction.objectStore(PROJECTS).delete(id)
  await done(transaction)
  if (entry) await dropUnused(entry.assets)
}

/** Deletes the files in `candidates` that no saved project uses any more. */
async function dropUnused(candidates: string[]) {
  const db = await open()
  const all = (await result(db.transaction(PROJECTS, "readonly").objectStore(PROJECTS).getAll())) as Stored[]
  const used = new Set(all.flatMap((entry) => entry.assets))
  const unused = candidates.filter((asset) => !used.has(asset))
  if (!unused.length) return
  const transaction = db.transaction(ASSETS, "readwrite")
  for (const asset of unused) transaction.objectStore(ASSETS).delete(asset)
  await done(transaction)
}

/** What this site stores in the browser, and how much it may (the browser's own estimate), in bytes. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null
  const estimate = await navigator.storage.estimate().catch(() => null)
  return estimate ? { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 } : null
}

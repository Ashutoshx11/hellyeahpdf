/**
 * Autosave: the open design is kept in this browser's IndexedDB (the document as data, each image as a Blob),
 * so a reload or a crash brings it back. Nothing leaves the device. "Keep files after reload" in the app's
 * settings switches this off and deletes what was kept.
 */

import type { EditorDocument } from "../model/document.ts"
import { parseDocument, usedAssets } from "../model/project.ts"

const DB_NAME = "hell-yeah-image-editor"
const PROJECT = "project"
const ASSETS = "assets"
const CURRENT = "current"

let database: Promise<IDBDatabase> | null = null

function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROJECT)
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

/** The kept design and its images, or null when there is none (or it can't be read). */
export async function loadSaved(): Promise<{ doc: EditorDocument; blobs: Map<string, Blob> } | null> {
  try {
    const db = await open()
    const transaction = db.transaction([PROJECT, ASSETS], "readonly")
    const raw = await result(transaction.objectStore(PROJECT).get(CURRENT))
    if (!raw) return null
    const doc = parseDocument(raw)
    const blobs = new Map<string, Blob>()
    for (const id of usedAssets(doc)) {
      const blob = await result(transaction.objectStore(ASSETS).get(id))
      if (!(blob instanceof Blob)) return null
      blobs.set(id, blob)
    }
    return { doc, blobs }
  } catch {
    return null
  }
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Saves the design. Images already stored aren't written again; ones no longer used are deleted. Saves run
 * one after another, so a slow one can't overwrite a newer one.
 */
export function save(doc: EditorDocument, blobs: Map<string, Blob>) {
  const run = queue.then(async () => {
    const db = await open()
    const stored = new Set((await result(db.transaction(ASSETS, "readonly").objectStore(ASSETS).getAllKeys())).map(String))
    const used = usedAssets(doc)
    const transaction = db.transaction([PROJECT, ASSETS], "readwrite")
    const assets = transaction.objectStore(ASSETS)
    for (const id of used) {
      const blob = blobs.get(id)
      if (!stored.has(id) && blob) assets.put(blob, id)
    }
    for (const id of stored) if (!used.includes(id)) assets.delete(id)
    transaction.objectStore(PROJECT).put(doc, CURRENT)
    await done(transaction)
  })
  queue = run.catch(() => undefined)
  return run
}

/** Forgets the kept design (a new design replaces it; switching "keep files" off clears it). */
export function clearSaved() {
  const run = queue.then(async () => {
    const db = await open()
    const transaction = db.transaction([PROJECT, ASSETS], "readwrite")
    transaction.objectStore(PROJECT).clear()
    transaction.objectStore(ASSETS).clear()
    await done(transaction)
  })
  queue = run.catch(() => undefined)
  return run
}

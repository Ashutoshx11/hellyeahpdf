/**
 * Autosave: the open project is kept in this browser's IndexedDB (the timeline as data, each media file as a Blob,
 * which browsers keep on disk), so a reload or a crash brings it back. Nothing leaves the device. "Keep files after
 * reload" in the app's settings switches this off and deletes what was kept.
 */

import type { VideoProject } from "../model/document.ts"
import { parseDocument, ProjectError } from "../model/project.ts"

const DB_NAME = "hell-yeah-video-editor"
const PROJECT = "project"
const MEDIA = "media"
const CURRENT = "current"

let database: Promise<IDBDatabase> | null = null

function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROJECT)
      request.result.createObjectStore(MEDIA)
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

export type Saved = { doc: VideoProject; blobs: Map<string, Blob> } | { error: string } | null

/** The kept project and its media, null when there's none, or why it couldn't be restored. */
export async function loadSaved(): Promise<Saved> {
  try {
    const db = await open()
    const transaction = db.transaction([PROJECT, MEDIA], "readonly")
    const raw = await result(transaction.objectStore(PROJECT).get(CURRENT))
    if (!raw) return null
    const doc = parseDocument(raw)
    const blobs = new Map<string, Blob>()
    for (const id of Object.keys(doc.assets)) {
      const blob = await result(transaction.objectStore(MEDIA).get(id))
      if (!(blob instanceof Blob)) return { error: `The saved project’s file “${doc.assets[id].name}” is missing from this browser’s storage.` }
      blobs.set(id, blob)
    }
    return { doc, blobs }
  } catch (error) {
    return error instanceof ProjectError ? { error: `The saved project couldn’t be restored: ${error.message}` } : null
  }
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Saves the project. Files already stored aren't written again and ones no longer in the bin are deleted. Saves run
 * one after another, so a slow one can't overwrite a newer one.
 */
export function save(doc: VideoProject, blobs: Map<string, Blob>) {
  const run = queue.then(async () => {
    const db = await open()
    const stored = new Set((await result(db.transaction(MEDIA, "readonly").objectStore(MEDIA).getAllKeys())).map(String))
    const used = Object.keys(doc.assets)
    const transaction = db.transaction([PROJECT, MEDIA], "readwrite")
    const media = transaction.objectStore(MEDIA)
    for (const id of used) {
      const blob = blobs.get(id)
      if (!stored.has(id) && blob) media.put(blob, id)
    }
    for (const id of stored) if (!used.includes(id)) media.delete(id)
    transaction.objectStore(PROJECT).put(doc, CURRENT)
    await done(transaction)
  })
  queue = run.catch(() => undefined)
  return run
}

/** Forgets the kept project (a new project replaces it; switching "keep files" off clears it). */
export function clearSaved() {
  const run = queue.then(async () => {
    const db = await open()
    const transaction = db.transaction([PROJECT, MEDIA], "readwrite")
    transaction.objectStore(PROJECT).clear()
    transaction.objectStore(MEDIA).clear()
    await done(transaction)
  })
  queue = run.catch(() => undefined)
  return run
}

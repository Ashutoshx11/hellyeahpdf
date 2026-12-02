/**
 * Autosave for an editor: one open project kept in this browser's IndexedDB, the document as data and each piece
 * of media as a Blob, so a reload or a crash brings it back. Nothing leaves the device. Editors honour "Keep
 * files after reload" (lib/workspace/tool-memory) by not saving, and clearing, when it's off.
 *
 *   const store = createProjectStore({ name: "hell-yeah-image-editor", parse: parseDocument, assetIds: usedAssets })
 *   await store.save(doc, blobs)   // only new media is written; media no longer used is deleted
 *   const saved = await store.load() // null when there's nothing (or it can't be read)
 */

const PROJECT = "project"
const ASSETS = "assets"
const CURRENT = "current"

export type ProjectStoreOptions<D> = {
  /** The IndexedDB database name; one per editor. */
  name: string
  /** Reads a stored document back, throwing when it can't be opened. */
  parse: (raw: unknown) => D
  /** The ids of the media a document uses. */
  assetIds: (doc: D) => string[]
}

export type ProjectStore<D> = {
  load: () => Promise<{ doc: D; blobs: Map<string, Blob> } | null>
  save: (doc: D, blobs: Map<string, Blob>) => Promise<void>
  clear: () => Promise<void>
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

export function createProjectStore<D>({ name, parse, assetIds }: ProjectStoreOptions<D>): ProjectStore<D> {
  let database: Promise<IDBDatabase> | null = null
  // Saves run one after another, so a slow one can't overwrite a newer one.
  let queue: Promise<unknown> = Promise.resolve()

  function open() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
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

  function queued(work: () => Promise<void>) {
    const run = queue.then(work)
    queue = run.catch(() => undefined)
    return run
  }

  return {
    async load() {
      try {
        const db = await open()
        const transaction = db.transaction([PROJECT, ASSETS], "readonly")
        const raw = await result(transaction.objectStore(PROJECT).get(CURRENT))
        if (!raw) return null
        const doc = parse(raw)
        const blobs = new Map<string, Blob>()
        for (const id of assetIds(doc)) {
          const blob = await result(transaction.objectStore(ASSETS).get(id))
          if (!(blob instanceof Blob)) return null
          blobs.set(id, blob)
        }
        return { doc, blobs }
      } catch {
        return null
      }
    },
    save: (doc, blobs) => queued(async () => {
      const db = await open()
      const stored = new Set((await result(db.transaction(ASSETS, "readonly").objectStore(ASSETS).getAllKeys())).map(String))
      const used = assetIds(doc)
      const transaction = db.transaction([PROJECT, ASSETS], "readwrite")
      const assets = transaction.objectStore(ASSETS)
      for (const id of used) {
        const blob = blobs.get(id)
        if (!stored.has(id) && blob) assets.put(blob, id)
      }
      for (const id of stored) if (!used.includes(id)) assets.delete(id)
      transaction.objectStore(PROJECT).put(doc, CURRENT)
      await done(transaction)
    }),
    clear: () => queued(async () => {
      const db = await open()
      const transaction = db.transaction([PROJECT, ASSETS], "readwrite")
      transaction.objectStore(PROJECT).clear()
      transaction.objectStore(ASSETS).clear()
      await done(transaction)
    }),
  }
}

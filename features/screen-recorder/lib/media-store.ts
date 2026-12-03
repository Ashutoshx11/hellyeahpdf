/** The project's files (recordings and images) by id, with object URLs for <video> elements and a change counter. */

export class MediaStore {
  private blobs = new Map<string, Blob>()
  private urls = new Map<string, string>()
  private listeners = new Set<() => void>()
  version = 0

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private changed() {
    this.version++
    this.listeners.forEach((listener) => listener())
  }

  get(id: string) {
    return this.blobs.get(id)
  }

  put(id: string, blob: Blob) {
    this.blobs.set(id, blob)
    const url = this.urls.get(id)
    if (url) { URL.revokeObjectURL(url); this.urls.delete(id) }
    this.changed()
  }

  url(id: string) {
    const blob = this.blobs.get(id)
    if (!blob) return null
    let url = this.urls.get(id)
    if (!url) this.urls.set(id, (url = URL.createObjectURL(blob)))
    return url
  }

  /** Drops every file not in `keep`. */
  retain(keep: string[]) {
    let removed = false
    for (const id of [...this.blobs.keys()]) {
      if (keep.includes(id)) continue
      this.blobs.delete(id)
      const url = this.urls.get(id)
      if (url) URL.revokeObjectURL(url)
      this.urls.delete(id)
      removed = true
    }
    if (removed) this.changed()
  }

  all() {
    return new Map(this.blobs)
  }

  record(ids: string[]) {
    return Object.fromEntries(ids.flatMap((id) => (this.blobs.has(id) ? [[id, this.blobs.get(id)!]] : [])))
  }
}

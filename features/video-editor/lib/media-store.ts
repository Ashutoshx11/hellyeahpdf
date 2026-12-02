/**
 * The media bin's files on the page: each asset's Blob, an object URL for <video>/<audio>/<img> (made once, revoked
 * when the file goes), and its thumbnail. Subscribers hear about every change.
 */

export class MediaStore {
  private files = new Map<string, Blob>()
  private urls = new Map<string, string>()
  private thumbs = new Map<string, string>()
  private listeners = new Set<() => void>()
  version = 0

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private changed() {
    this.version++
    this.listeners.forEach((listener) => listener())
  }

  put(id: string, blob: Blob) {
    if (this.files.get(id) === blob) return
    this.drop(id)
    this.files.set(id, blob)
    this.changed()
  }

  get(id: string) {
    return this.files.get(id) ?? null
  }

  has(id: string) {
    return this.files.has(id)
  }

  url(id: string) {
    const blob = this.files.get(id)
    if (!blob) return null
    let url = this.urls.get(id)
    if (!url) this.urls.set(id, (url = URL.createObjectURL(blob)))
    return url
  }

  setThumbnail(id: string, blob: Blob) {
    const old = this.thumbs.get(id)
    if (old) URL.revokeObjectURL(old)
    this.thumbs.set(id, URL.createObjectURL(blob))
    this.changed()
  }

  thumbnail(id: string) {
    return this.thumbs.get(id) ?? null
  }

  private drop(id: string) {
    for (const map of [this.urls, this.thumbs]) {
      const url = map.get(id)
      if (url) URL.revokeObjectURL(url)
      map.delete(id)
    }
    this.files.delete(id)
  }

  remove(id: string) {
    this.drop(id)
    this.changed()
  }

  clear() {
    for (const id of [...this.files.keys()]) this.drop(id)
    this.changed()
  }

  /** Every file, by asset id (for autosave, the project file and the export). */
  blobs() {
    return new Map(this.files)
  }

  record(): Record<string, Blob> {
    return Object.fromEntries(this.files)
  }
}

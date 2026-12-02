/**
 * What the two browsers say to each other. Control messages are small JSON; file bytes travel as
 * binary pieces with a small header, sent one after another so memory stays flat on both sides.
 */

/** Bytes per piece. Small enough to keep memory flat and progress smooth, big enough to stay fast. */
export const PIECE_BYTES = 1024 * 1024
/** Largest single file; the receiver holds it (in memory or browser-managed disk) until it's saved. */
export const MAX_FILE_BYTES = 2 * 1024 ** 3
/** Largest total, so a phone doesn't run out of room halfway. */
export const MAX_TOTAL_BYTES = 4 * 1024 ** 3
export const MAX_FILES = 500

export type SharedFile = { id: string; name: string; size: number; type: string }

export type Control =
  /** Sender → receiver, on joining and whenever the list changes. */
  | { type: "manifest"; files: SharedFile[] }
  /** Receiver → sender: send me these. `transfer` tags the pieces, so strays from an earlier, stopped transfer are ignored. */
  | { type: "request"; fileIds: string[]; transfer: string }
  /** Either way: stop the transfer in progress. */
  | { type: "cancel" }
  /** Sender → receiver: the sender stopped sharing (closed the session or emptied the list). */
  | { type: "stopped" }

export type PieceHeader = { transfer: string; fileId: string; index: number; offset: number; last: boolean }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isSize = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0

/** Checks a message from the other browser; anything malformed is ignored rather than trusted. */
export function readControl(value: unknown): Control | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case "manifest": {
      if (!Array.isArray(value.files) || value.files.length > MAX_FILES) return null
      const files = value.files.filter((file): file is SharedFile => isRecord(file) && typeof file.id === "string" && file.id.length <= 64
        && typeof file.name === "string" && file.name.length > 0 && file.name.length <= 255 && isSize(file.size) && file.size <= MAX_FILE_BYTES
        && typeof file.type === "string" && file.type.length <= 255)
      if (files.length !== value.files.length || new Set(files.map((file) => file.id)).size !== files.length) return null
      return { type: "manifest", files: files.map(({ id, name, size, type }) => ({ id, name: safeFileName(name), size, type })) }
    }
    case "request":
      return Array.isArray(value.fileIds) && value.fileIds.length <= MAX_FILES && value.fileIds.every((id) => typeof id === "string") && typeof value.transfer === "string" && value.transfer.length <= 64
        ? { type: "request", fileIds: value.fileIds as string[], transfer: value.transfer }
        : null
    case "cancel":
    case "stopped":
      return { type: value.type }
    default:
      return null
  }
}

export function readPieceHeader(value: unknown): PieceHeader | null {
  if (!isRecord(value) || typeof value.transfer !== "string" || typeof value.fileId !== "string" || !isSize(value.index) || !isSize(value.offset) || typeof value.last !== "boolean") return null
  return { transfer: value.transfer, fileId: value.fileId, index: value.index, offset: value.offset, last: value.last }
}

/** A name that is safe to save: no folders, no control characters, never empty. */
export function safeFileName(name: string) {
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, "").split(/[\\/]/).pop()!.trim().replace(/^\.+/, "")
  return cleaned.slice(0, 200) || "file"
}

/** Names for saving several files together, with "name (2).ext" for repeats. */
export function uniqueNames(names: string[]) {
  const used = new Set<string>()
  return names.map((name) => {
    let candidate = name
    const dot = name.lastIndexOf(".")
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""]
    for (let copy = 2; used.has(candidate.toLowerCase()); copy += 1) candidate = `${stem} (${copy})${ext}`
    used.add(candidate.toLowerCase())
    return candidate
  })
}

/** The pieces a file is sent in: [offset, end) ranges. An empty file is one empty piece. */
export function pieces(size: number, pieceBytes = PIECE_BYTES) {
  if (size === 0) return [{ index: 0, offset: 0, end: 0 }]
  return Array.from({ length: Math.ceil(size / pieceBytes) }, (_, index) => ({ index, offset: index * pieceBytes, end: Math.min(size, (index + 1) * pieceBytes) }))
}

export type IncomingFile = SharedFile & { received: number; done: boolean; blob?: Blob }

/**
 * Puts a file back together on the receiving side. Pieces must arrive in order and add up to the
 * size the sender announced; anything else is an error, so a damaged file is never offered.
 */
export class FileAssembler {
  private parts: Blob[] = []
  private nextIndex = 0
  received = 0
  readonly file: SharedFile

  constructor(file: SharedFile) {
    this.file = file
  }

  add(header: PieceHeader, bytes: Uint8Array) {
    if (header.fileId !== this.file.id) throw new Error("A piece of another file arrived.")
    if (header.index !== this.nextIndex || header.offset !== this.received) throw new Error(`“${this.file.name}” arrived out of order. Try again.`)
    if (this.received + bytes.byteLength > this.file.size) throw new Error(`“${this.file.name}” is bigger than the sender said. It was not saved.`)
    if (bytes.byteLength) this.parts.push(new Blob([bytes as Uint8Array<ArrayBuffer>]))
    this.received += bytes.byteLength
    this.nextIndex += 1
    if (!header.last) return null
    if (this.received !== this.file.size) throw new Error(`“${this.file.name}” arrived incomplete. It was not saved.`)
    const blob = new Blob(this.parts, { type: this.file.type || "application/octet-stream" })
    this.parts = []
    return blob
  }
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

/** Bytes per second, as "4.2 MB/s". */
export function formatRate(bytesPerSecond: number) {
  return `${formatSize(Math.round(bytesPerSecond))}/s`
}

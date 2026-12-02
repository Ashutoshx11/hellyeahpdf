/**
 * The two sides of a share, without React or WebRTC: a Sender offers files to everyone who joins,
 * and a Receiver asks for them and puts them back together. Both talk through a Session, so tests
 * can connect them with a fake network.
 */
import type { Session, SessionHandlers } from "../lib/session.ts"
import { FileAssembler, MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES, pieces, type Control, type IncomingFile, type PieceHeader, type SharedFile } from "./protocol.ts"

export type OpenSession = (code: string, handlers: SessionHandlers) => Promise<Session>

type Listener = () => void

class Store<T> {
  private listeners = new Set<Listener>()
  protected state: T
  constructor(state: T) {
    this.state = state
  }
  getSnapshot = () => this.state
  subscribe = (listener: Listener) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  protected set(change: Partial<T>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach((listener) => listener())
  }
}

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now())

/* ---------------------------------------------------------------- sender */

export type ReceiverStatus = "connected" | "sending" | "done" | "cancelled" | "failed"
export type ReceiverView = { peerId: string; status: ReceiverStatus; sent: number; total: number; fileCount: number; current?: string; rate: number; error?: string }

export type SenderState = {
  phase: "idle" | "connecting" | "sharing" | "stopped"
  code: string | null
  files: (SharedFile & { file: File })[]
  receivers: ReceiverView[]
  error: string | null
}

/** Why some chosen files can't be shared, or null when they all can. */
export function checkFiles(files: { name: string; size: number }[]) {
  if (files.length > MAX_FILES) return `Share at most ${MAX_FILES} files at a time.`
  const tooBig = files.find((file) => file.size > MAX_FILE_BYTES)
  if (tooBig) return `“${tooBig.name}” is over 2 GB, the most one file can be.`
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) return "Together these are over 4 GB. Share fewer at a time."
  return null
}

export class Sender extends Store<SenderState> {
  private session: Session | null = null
  private transfers = new Map<string, AbortController>()
  private attempt = 0
  private open: OpenSession

  constructor(open: OpenSession) {
    super({ phase: "idle", code: null, files: [], receivers: [], error: null })
    this.open = open
  }

  /** Replaces what's on offer. Everyone connected sees the new list straight away. */
  setFiles(files: File[]) {
    const problem = checkFiles(files)
    if (problem) {
      this.set({ error: problem })
      return false
    }
    const kept = new Map(this.state.files.map((entry) => [entry.file, entry]))
    this.set({ error: null, files: files.map((file) => kept.get(file) ?? { id: crypto.randomUUID(), name: file.name, size: file.size, type: file.type, file }) })
    if (this.session) void this.session.sendControl(this.manifest()).catch(() => {})
    return true
  }

  async start(code: string) {
    if (this.state.phase !== "idle" && this.state.phase !== "stopped") return
    const attempt = ++this.attempt
    this.set({ phase: "connecting", code, receivers: [], error: null })
    try {
      const session = await this.open(code, {
        peerJoined: (peerId) => this.joined(peerId),
        peerLeft: (peerId) => this.left(peerId),
        control: (message, peerId) => this.control(message, peerId),
        piece: () => {},
        problem: (message, peerId) => this.problem(message, peerId),
      })
      // Stopped while connecting: let go of the connection nobody wants any more.
      if (attempt !== this.attempt) return void session.leave().catch(() => {})
      this.session = session
      this.set({ phase: "sharing" })
    } catch {
      if (attempt === this.attempt) this.set({ phase: "idle", code: null, error: "Couldn’t start sharing. Check your internet connection and try again." })
    }
  }

  async stop() {
    this.attempt += 1
    const session = this.session
    this.session = null
    this.transfers.forEach((controller) => controller.abort())
    this.transfers.clear()
    this.set({ phase: "stopped", code: null, receivers: [] })
    if (session) {
      await session.sendControl({ type: "stopped" }).catch(() => {})
      await session.leave().catch(() => {})
    }
  }

  private manifest(): Control {
    return { type: "manifest", files: this.state.files.map(({ id, name, size, type }) => ({ id, name, size, type })) }
  }

  private patch(peerId: string, change: Partial<ReceiverView>) {
    this.set({ receivers: this.state.receivers.map((receiver) => receiver.peerId === peerId ? { ...receiver, ...change } : receiver) })
  }

  private joined(peerId: string) {
    if (!this.state.receivers.some((receiver) => receiver.peerId === peerId)) {
      this.set({ receivers: [...this.state.receivers, { peerId, status: "connected", sent: 0, total: 0, fileCount: 0, rate: 0 }] })
    }
    void this.session?.sendControl(this.manifest(), peerId).catch(() => {})
  }

  private left(peerId: string) {
    this.transfers.get(peerId)?.abort()
    this.transfers.delete(peerId)
    this.set({ receivers: this.state.receivers.filter((receiver) => receiver.peerId !== peerId) })
  }

  private problem(message: string, peerId?: string) {
    if (peerId && this.state.receivers.some((receiver) => receiver.peerId === peerId)) this.patch(peerId, { status: "failed", error: message })
    else this.set({ error: message })
  }

  private control(message: Control, peerId: string) {
    if (message.type === "request") void this.send(peerId, message.fileIds, message.transfer)
    else if (message.type === "cancel") {
      this.transfers.get(peerId)?.abort()
      this.transfers.delete(peerId)
      if (this.state.receivers.some((receiver) => receiver.peerId === peerId)) this.patch(peerId, { status: "cancelled", current: undefined, rate: 0 })
    }
  }

  private async send(peerId: string, fileIds: string[], transfer: string) {
    const session = this.session
    if (!session) return
    if (!this.state.receivers.some((receiver) => receiver.peerId === peerId)) this.joined(peerId)
    this.transfers.get(peerId)?.abort()
    const controller = new AbortController()
    this.transfers.set(peerId, controller)
    // A snapshot: taking a file off the list doesn't break a transfer already asked for.
    const byId = new Map(this.state.files.map((entry) => [entry.id, entry]))
    const files = [...new Set(fileIds)].map((id) => byId.get(id)).filter((entry) => entry !== undefined)
    const total = files.reduce((sum, entry) => sum + entry.size, 0)
    this.patch(peerId, { status: "sending", sent: 0, total, fileCount: files.length, rate: 0, error: undefined })
    const started = now()
    let sent = 0
    try {
      for (const entry of files) {
        this.patch(peerId, { current: entry.name })
        for (const range of pieces(entry.size)) {
          if (controller.signal.aborted) return
          const header: PieceHeader = { transfer, fileId: entry.id, index: range.index, offset: range.offset, last: range.end === entry.size }
          await session.sendPiece(header, entry.file.slice(range.offset, range.end), peerId, controller.signal)
          sent += range.end - range.offset
          const seconds = (now() - started) / 1000
          this.patch(peerId, { sent, rate: seconds > 0 ? sent / seconds : 0 })
        }
      }
      if (!controller.signal.aborted) this.patch(peerId, { status: "done", current: undefined, rate: 0 })
    } catch {
      if (!controller.signal.aborted && this.state.receivers.some((receiver) => receiver.peerId === peerId)) {
        this.patch(peerId, { status: "failed", current: undefined, rate: 0, error: "The connection dropped. They can ask again." })
      }
    } finally {
      if (this.transfers.get(peerId) === controller) this.transfers.delete(peerId)
    }
  }
}

/* -------------------------------------------------------------- receiver */

export type ReceiverPhase = "idle" | "connecting" | "waiting" | "ready" | "receiving" | "done" | "ended"

export type ReceiverState = {
  phase: ReceiverPhase
  code: string | null
  /** What the sender is offering. */
  offered: SharedFile[]
  /** Files asked for, with what has arrived. */
  files: IncomingFile[]
  received: number
  total: number
  rate: number
  /** Why the share ended or a transfer failed, said plainly. */
  notice: string | null
}

export class Receiver extends Store<ReceiverState> {
  private session: Session | null = null
  private senderId: string | null = null
  private assemblers = new Map<string, FileAssembler>()
  private started = 0
  private transfer = ""
  private attempt = 0
  private open: OpenSession

  constructor(open: OpenSession) {
    super({ phase: "idle", code: null, offered: [], files: [], received: 0, total: 0, rate: 0, notice: null })
    this.open = open
  }

  async join(code: string) {
    if (this.state.phase !== "idle") return
    const attempt = ++this.attempt
    this.set({ phase: "connecting", code, notice: null, offered: [], files: [] })
    try {
      const session = await this.open(code, {
        peerJoined: () => {},
        peerLeft: (peerId) => this.left(peerId),
        control: (message, peerId) => this.control(message, peerId),
        piece: (header, bytes, peerId) => this.piece(header, bytes, peerId),
        problem: (message) => {
          if (this.state.phase === "connecting" || this.state.phase === "waiting") this.set({ notice: message })
        },
      })
      if (attempt !== this.attempt) return void session.leave().catch(() => {})
      this.session = session
      if ((this.state.phase as ReceiverPhase) === "connecting") this.set({ phase: "waiting" })
    } catch {
      if (attempt === this.attempt) this.set({ phase: "idle", code: null, notice: "Couldn’t connect. Check your internet connection and try again." })
    }
  }

  /** Ask the sender for these files (all of them by default). */
  request(fileIds = this.state.offered.map((file) => file.id)) {
    const wanted = this.state.offered.filter((file) => fileIds.includes(file.id))
    if (!this.session || !this.senderId || !wanted.length || this.state.phase === "receiving") return
    this.assemblers = new Map(wanted.map((file) => [file.id, new FileAssembler(file)]))
    this.transfer = crypto.randomUUID()
    this.started = now()
    this.set({
      phase: "receiving",
      notice: null,
      files: wanted.map((file) => ({ ...file, received: 0, done: false })),
      received: 0,
      total: wanted.reduce((sum, file) => sum + file.size, 0),
      rate: 0,
    })
    void this.session.sendControl({ type: "request", fileIds: wanted.map((file) => file.id), transfer: this.transfer }, this.senderId).catch(() => this.fail("Couldn’t reach the sender. Ask them to keep the page open, then try again."))
  }

  cancel() {
    if (this.state.phase !== "receiving") return
    if (this.session && this.senderId) void this.session.sendControl({ type: "cancel" }, this.senderId).catch(() => {})
    this.finish("ready", "Stopped. Files that finished can still be saved.")
  }

  async leave() {
    this.attempt += 1
    const session = this.session
    this.session = null
    this.senderId = null
    this.assemblers.clear()
    this.set({ phase: "idle", code: null, offered: [], files: [], received: 0, total: 0, rate: 0, notice: null })
    await session?.leave().catch(() => {})
  }

  /** Ends a transfer: unfinished files are dropped, finished ones kept for saving. */
  private finish(phase: ReceiverPhase, notice: string | null) {
    this.assemblers.clear()
    const files = this.state.files.filter((file) => file.done)
    this.set({ phase, notice, files, received: files.reduce((sum, file) => sum + file.size, 0), total: files.reduce((sum, file) => sum + file.size, 0), rate: 0 })
  }

  private fail(message: string) {
    if (this.state.phase === "receiving") this.finish(this.senderId ? "ready" : "ended", message)
  }

  private control(message: Control, peerId: string) {
    if (message.type === "manifest") {
      // The first device to offer files is the sender; another one only takes over once it has left.
      if (this.senderId && this.senderId !== peerId) return
      this.senderId = peerId
      // Mid-transfer or after it, a changed list is just shown; what was asked for carries on.
      if (this.state.phase === "receiving" || this.state.phase === "done") this.set({ offered: message.files })
      else this.set({ offered: message.files, phase: message.files.length ? "ready" : "waiting", notice: this.state.phase === "ready" ? this.state.notice : null })
      return
    }
    if (peerId !== this.senderId) return
    if (message.type === "stopped") {
      this.senderId = null
      this.set({ offered: [] })
      if (this.state.phase === "receiving") this.finish("ended", "The sender stopped sharing before everything arrived. Files that finished can still be saved.")
      else this.set({ phase: "ended", notice: "The sender stopped sharing." })
    } else if (message.type === "cancel") {
      this.finish("ready", "The sender stopped this transfer. Files that finished can still be saved.")
    }
  }

  private left(peerId: string) {
    if (peerId !== this.senderId) return
    this.senderId = null
    this.set({ offered: [] })
    if (this.state.phase === "receiving") this.finish("ended", "The sender left before everything arrived. Files that finished can still be saved.")
    else if (this.state.phase !== "done") this.set({ phase: "ended", notice: "The sender closed the page." })
  }

  private piece(header: PieceHeader, bytes: Uint8Array, peerId: string) {
    if (peerId !== this.senderId || this.state.phase !== "receiving" || header.transfer !== this.transfer) return
    const assembler = this.assemblers.get(header.fileId)
    if (!assembler) return
    let blob: Blob | null
    try {
      blob = assembler.add(header, bytes)
    } catch (caught) {
      if (this.session && this.senderId) void this.session.sendControl({ type: "cancel" }, this.senderId).catch(() => {})
      this.finish("ready", caught instanceof Error ? caught.message : "A file arrived damaged. It was not saved.")
      return
    }
    const received = this.state.received + bytes.byteLength
    const seconds = (now() - this.started) / 1000
    const files = this.state.files.map((file) => file.id === header.fileId ? { ...file, received: assembler.received, done: Boolean(blob), blob: blob ?? undefined } : file)
    if (blob) this.assemblers.delete(header.fileId)
    const done = files.every((file) => file.done)
    this.set({ files, received, rate: done ? 0 : seconds > 0 ? received / seconds : 0, phase: done ? "done" : "receiving" })
  }
}

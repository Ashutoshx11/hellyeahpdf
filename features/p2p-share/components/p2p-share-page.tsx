"use client"

import * as React from "react"
import qrcode from "qrcode-generator"
import { ArrowDownToLine, Check, CircleAlert, Copy, Download, File as FileIcon, Link2, LoaderCircle, Radio, Send, ShieldCheck, Trash2, Upload, Wifi, X } from "lucide-react"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import { formatRate, formatSize, uniqueNames, type IncomingFile } from "../model/protocol"
import { createShareCode, linkedJoinText, parseShareCode, shareLink } from "../model/share-code"
import { Receiver, Sender, type OpenSession, type ReceiverState, type ReceiverView, type SenderState } from "../model/transfer"
import { ToolPage, PrivacyNote } from "@/components/workspace/page-layout"

// WebRTC code loads only once someone shares or receives.
const open: OpenSession = async (code, handlers) => (await import("../lib/session")).openSession(code, handlers)

// One share per tab, kept while you move around the app, until you stop it or close the tab.
let sender: Sender | null = null
let receiver: Receiver | null = null
const getSender = () => (sender ??= new Sender(open))
const getReceiver = () => (receiver ??= new Receiver(open))

const idleSender: SenderState = { phase: "idle", code: null, files: [], receivers: [], error: null }
const idleReceiver: ReceiverState = { phase: "idle", code: null, offered: [], files: [], received: 0, total: 0, rate: 0, notice: null }

function useSender() {
  return React.useSyncExternalStore((listener) => getSender().subscribe(listener), () => getSender().getSnapshot(), () => idleSender)
}

function useReceiver() {
  return React.useSyncExternalStore((listener) => getReceiver().subscribe(listener), () => getReceiver().getSnapshot(), () => idleReceiver)
}

/** Keeps the screen on while files move, and asks before the tab is closed mid-share. */
function useKeepAlive(active: boolean) {
  React.useEffect(() => {
    if (!active) return
    let lock: { release: () => Promise<void> } | null = null
    let cancelled = false
    const request = () => {
      const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
      if (document.visibilityState === "visible" && wakeLock) {
        void wakeLock.request("screen").then((next) => {
          if (cancelled) void next.release().catch(() => {})
          else lock = next
        }).catch(() => {})
      }
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    request()
    document.addEventListener("visibilitychange", request)
    window.addEventListener("beforeunload", warn)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", request)
      window.removeEventListener("beforeunload", warn)
      void lock?.release().catch(() => {})
    }
  }, [active])
}

function percent(part: number, whole: number) {
  return whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 100
}

function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="progress-dither h-full bg-primary transition-[width] duration-300" style={{ width: `${value}%` }} />
    </div>
  )
}

function QrCode({ text }: { text: string }) {
  const { size, path } = React.useMemo(() => {
    const qr = qrcode(0, "M")
    qr.addData(text)
    qr.make()
    const count = qr.getModuleCount()
    let d = ""
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) d += `M${col + 2} ${row + 2}h1v1h-1z`
    return { size: count + 4, path: d }
  }, [text])
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="size-40 rounded-xl bg-white p-1" role="img" aria-label="QR code for the share link" shapeRendering="crispEdges">
      <path d={path} fill="#111" />
    </svg>
  )
}

function useCopied() {
  const [copied, setCopied] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setCopied(null)
    }
  }
  return { copied, copy }
}

function FileRow({ name, size, children, detail }: { name: string; size: number; detail?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileIcon className="size-[18px]" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px]/[18px] font-medium">{name}</span>
        <span className="mt-0.5 block text-[11px] text-muted-foreground">{formatSize(size)}</span>
        {detail}
      </span>
      {children}
    </li>
  )
}

/* ------------------------------------------------------------------ send */

const receiverStatus: Record<ReceiverView["status"], string> = {
  connected: "Connected, choosing files",
  sending: "Receiving",
  done: "Got everything",
  cancelled: "Stopped receiving",
  failed: "Couldn’t connect",
}

function SendPanel() {
  const state = useSender()
  const [dragging, setDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const { copied, copy } = useCopied()
  const active = state.phase === "connecting" || state.phase === "sharing"
  useKeepAlive(active && state.files.length > 0)
  const link = state.code && typeof window !== "undefined" ? shareLink(window.location.origin, state.code) : null
  const totalSize = state.files.reduce((sum, file) => sum + file.size, 0)

  const add = (list: FileList | File[]) => {
    const incoming = Array.from(list)
    if (incoming.length) getSender().setFiles([...state.files.map((entry) => entry.file), ...incoming])
  }
  const remove = (id: string) => getSender().setFiles(state.files.filter((entry) => entry.id !== id).map((entry) => entry.file))

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="send-files-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 id="send-files-heading" className="text-[13px]/[18px] font-medium">Files to send</h2>
            <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{state.files.length ? `${state.files.length} file${state.files.length === 1 ? "" : "s"} · ${formatSize(totalSize)}` : "Any kind of file, up to 2 GB each."}</p>
          </div>
          {state.files.length > 0 && (
            <ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()}>
              <Upload className="size-4" aria-hidden="true" /> Add files
            </ActionButton>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" multiple aria-label="Choose files to send" onChange={(event) => { if (event.target.files) add(event.target.files); event.target.value = "" }} />
        <div
          className="p-4 sm:p-5"
          onDragOver={(event) => { if (state.files.length) event.preventDefault() }}
          onDrop={(event) => { if (state.files.length) { event.preventDefault(); add(event.dataTransfer.files) } }}
        >
          {state.files.length === 0 ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); add(event.dataTransfer.files) }}
              className={cn("group flex min-h-[340px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]")}
            >
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><Send className="size-6" aria-hidden="true" /></span>
              <span className="mt-5 text-base font-medium text-foreground">Drop files to send</span>
              <span className="mt-2 max-w-sm text-[13px] leading-6 text-muted-foreground">PDFs, photos, videos, anything. They go straight to the other device and are never uploaded.</span>
              <ActionLabel className="mt-5">Choose files</ActionLabel>
            </button>
          ) : (
            <ul className="space-y-2">
              {state.files.map((entry) => (
                <FileRow key={entry.id} name={entry.name} size={entry.size}>
                  <button type="button" aria-label={`Remove ${entry.name}`} onClick={() => remove(entry.id)} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </FileRow>
              ))}
            </ul>
          )}
        </div>
      </section>

      <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-label="Share">
        {state.phase === "sharing" && state.code && link ? (
          <div>
            <p className="flex items-center gap-2 text-[12px]/[16px] font-medium text-primary"><Radio className="size-3.5 animate-pulse" aria-hidden="true" /> Sharing</p>
            <h2 className="mt-3 text-base font-semibold">Open this on the other device</h2>
            <div className="mt-4 flex justify-center"><QrCode text={link} /></div>
            <p className="mt-4 text-[11px] text-muted-foreground">Or enter this code under Receive:</p>
            <p className="mt-1 select-all font-mono text-lg font-semibold tracking-[0.08em]" data-testid="share-code">{state.code}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <ActionButton size="md" onClick={() => void copy("link", link)}>
                {copied === "link" ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />} {copied === "link" ? "Copied" : "Copy link"}
              </ActionButton>
              <ActionButton tone="secondary" size="md" onClick={() => void copy("code", state.code!)}>
                {copied === "code" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copied === "code" ? "Copied" : "Copy code"}
              </ActionButton>
            </div>

            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-[12px]/[16px] font-medium">Devices</h3>
              {state.receivers.length === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-[12px]/[16px] text-muted-foreground" role="status"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> Waiting for someone to open the link…</p>
              ) : (
                <ul className="mt-2 space-y-3" aria-label="Connected devices">
                  {state.receivers.map((entry, index) => (
                    <li key={entry.peerId} className="text-[12px]/[16px]" data-receiver-status={entry.status}>
                      <p className="flex items-center justify-between gap-2">
                        <span className="font-medium">Device {index + 1}</span>
                        <span className={entry.status === "failed" ? "text-destructive" : "text-muted-foreground"}>{receiverStatus[entry.status]}</span>
                      </p>
                      {(entry.status === "sending" || entry.status === "done") && (
                        <div className="mt-1.5 space-y-1">
                          <ProgressBar value={percent(entry.sent, entry.total)} label={`Sent to device ${index + 1}`} />
                          <p className="truncate text-[11px] text-muted-foreground">
                            {formatSize(entry.sent)} of {formatSize(entry.total)}{entry.status === "sending" && entry.rate > 0 ? ` · ${formatRate(entry.rate)}` : ""}{entry.current && entry.status === "sending" ? ` · ${entry.current}` : ""}
                          </p>
                        </div>
                      )}
                      {entry.error && <p className="mt-1 text-[11px] text-destructive">{entry.error}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="mt-4 rounded-xl bg-muted/60 px-3 py-2 text-[11px] leading-4 text-muted-foreground">Keep this tab open until they have everything. You can add or remove files while sharing.</p>
            <ActionButton tone="secondary" className="mt-4 w-full" onClick={() => void getSender().stop()}>
              <X className="size-4" aria-hidden="true" /> Stop sharing
            </ActionButton>
          </div>
        ) : (
          <div>
            <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Wifi className="size-5" aria-hidden="true" /></span>
            <h2 className="mt-5 text-base font-semibold">{state.phase === "stopped" ? "Sharing stopped" : "How it works"}</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-[12px] leading-5 text-muted-foreground">
              <li>Add files and create a link.</li>
              <li>Open the link on the other device, scan the QR code, or type the code under Receive.</li>
              <li>Files go directly between the two browsers, encrypted. Nothing is uploaded.</li>
            </ol>
            <ActionButton className="mt-6 w-full" disabled={!state.files.length || state.phase === "connecting"} onClick={() => void getSender().start(createShareCode())}>
              {state.phase === "connecting" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
              {state.phase === "connecting" ? "Creating link…" : state.phase === "stopped" ? "Share again" : "Create share link"}
            </ActionButton>
          </div>
        )}
        {state.error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{state.error}</p>}
      </aside>
    </div>
  )
}

/* --------------------------------------------------------------- receive */

function saveFile(file: IncomingFile, name = file.name) {
  if (file.blob) downloadPdfArtifact(file.blob, name)
}

async function saveAll(files: IncomingFile[]) {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  const names = uniqueNames(files.map((file) => file.name))
  files.forEach((file, index) => zip.file(names[index], file.blob!))
  downloadPdfArtifact(await zip.generateAsync({ type: "blob", compression: "STORE" }), "shared-files.zip")
}

function ReceivePanel({ initialCode, brokenLink }: { initialCode: string | null; brokenLink: string | null }) {
  const state = useReceiver()
  const [typed, setTyped] = React.useState(initialCode ?? brokenLink ?? "")
  const [invalid, setInvalid] = React.useState(brokenLink !== null)
  const [slow, setSlow] = React.useState(false)
  const [zipping, setZipping] = React.useState(false)
  useKeepAlive(state.phase === "receiving")

  const looking = state.phase === "connecting" || state.phase === "waiting"
  React.useEffect(() => {
    if (!looking) return
    const timer = window.setTimeout(() => setSlow(true), 15_000)
    return () => {
      window.clearTimeout(timer)
      setSlow(false)
    }
  }, [looking])

  const connect = (event: React.FormEvent) => {
    event.preventDefault()
    const code = parseShareCode(typed)
    setInvalid(!code)
    if (code) {
      setTyped(code)
      void getReceiver().join(code)
    }
  }

  const finished = state.files.filter((file) => file.done && file.blob)
  const offeredSize = state.offered.reduce((sum, file) => sum + file.size, 0)

  if (state.phase === "idle") {
    return (
      <section className="placeholder-panel mx-auto max-w-xl rounded-3xl p-6 sm:p-8" aria-labelledby="receive-heading">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ArrowDownToLine className="size-5" aria-hidden="true" /></span>
        <h2 id="receive-heading" className="mt-5 text-lg font-semibold">Receive files</h2>
        <p className="mt-2 text-[13px] leading-6 text-muted-foreground">Open the sender’s link on this device, or type the code they see.</p>
        <form className="mt-5 flex flex-col gap-3 sm:flex-row" onSubmit={connect}>
          <label className="sr-only" htmlFor="share-code-input">Share code or link</label>
          <input
            id="share-code-input"
            value={typed}
            onChange={(event) => { setTyped(event.target.value); setInvalid(false) }}
            placeholder="7K2Q-M9XD-4TRB-HC0W"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={invalid ? "share-code-error" : undefined}
            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3.5 font-mono text-[13px]/[18px] tracking-[0.06em] uppercase outline-none placeholder:normal-case placeholder:tracking-normal focus-visible:ring-2 focus-visible:ring-ring"
          />
          <ActionButton type="submit" disabled={!typed.trim()}>Connect</ActionButton>
        </form>
        {invalid && <p id="share-code-error" className="mt-3 text-[12px]/[16px] text-destructive" role="alert">That isn’t a share code. Codes have 16 letters and numbers, like 7K2Q-M9XD-4TRB-HC0W.</p>}
        {state.notice && <p className="mt-3 text-[12px]/[16px] text-destructive" role="alert">{state.notice}</p>}
      </section>
    )
  }

  return (
    <section className="placeholder-panel mx-auto max-w-2xl overflow-hidden rounded-3xl" aria-labelledby="receive-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="receive-heading" className="text-[13px]/[18px] font-medium">
            {looking ? "Looking for the sender…" : state.phase === "ready" ? `${state.offered.length} file${state.offered.length === 1 ? "" : "s"} ready to receive` : state.phase === "receiving" ? "Receiving…" : state.phase === "done" ? "All files received" : "Share ended"}
          </h2>
          <p className="mt-1 font-mono text-[11px] tracking-[0.06em] text-muted-foreground">{state.code}</p>
        </div>
        <ActionButton tone="secondary" size="md" onClick={() => { void getReceiver().leave(); setTyped("") }}>
          {state.phase === "done" || state.phase === "ended" ? "Enter another code" : "Disconnect"}
        </ActionButton>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {looking && (
          <div className="flex flex-col items-center py-10 text-center" role="status">
            <LoaderCircle className="size-6 animate-spin text-primary" aria-hidden="true" />
            <p className="mt-4 text-[13px]/[18px] font-medium">{state.phase === "connecting" ? "Connecting…" : "Connected. Waiting for the sender’s files…"}</p>
            {slow && <p className="mt-2 max-w-sm text-[12px] leading-5 text-muted-foreground">Still looking. Check the code is right and the sender’s page is open with files added. Both devices need internet to find each other.</p>}
          </div>
        )}

        {state.notice && <p className={cn("rounded-xl border px-3 py-2.5 text-[12px] leading-5", state.phase === "ended" || state.phase === "ready" ? "border-amber-500/25 bg-amber-500/10 text-foreground" : "border-destructive/20 bg-destructive/10 text-destructive")} role="alert">{state.notice}</p>}

        {state.phase === "receiving" && (
          <div className="space-y-2">
            <ProgressBar value={percent(state.received, state.total)} label="Received" />
            <p className="text-[12px]/[16px] text-muted-foreground">{formatSize(state.received)} of {formatSize(state.total)}{state.rate > 0 ? ` · ${formatRate(state.rate)}` : ""}</p>
          </div>
        )}

        {(state.phase === "receiving" || state.phase === "done" || state.phase === "ended" || (state.phase === "ready" && finished.length > 0)) && state.files.length > 0 && (
          <ul className="space-y-2" aria-label="Received files">
            {state.files.map((file) => (
              <FileRow key={file.id} name={file.name} size={file.size} detail={!file.done && <div className="mt-2"><ProgressBar value={percent(file.received, file.size)} label={`${file.name} received`} /></div>}>
                {file.done && file.blob && (
                  <ActionButton tone="secondary" size="sm" aria-label={`Save ${file.name}`} onClick={() => saveFile(file)}>
                    <Download className="size-3.5" aria-hidden="true" /> Save
                  </ActionButton>
                )}
              </FileRow>
            ))}
          </ul>
        )}

        {state.phase === "ready" && (
          <>
            <ul className="space-y-2" aria-label="Files on offer">
              {state.offered.map((file) => <FileRow key={file.id} name={file.name} size={file.size} />)}
            </ul>
            <ActionButton className="w-full" onClick={() => getReceiver().request()}>
              <ArrowDownToLine className="size-4" aria-hidden="true" /> Receive {state.offered.length === 1 ? "file" : `all ${state.offered.length} files`} · {formatSize(offeredSize)}
            </ActionButton>
          </>
        )}

        {state.phase === "receiving" && (
          <ActionButton tone="secondary" className="w-full" onClick={() => getReceiver().cancel()}>
            <X className="size-4" aria-hidden="true" /> Stop receiving
          </ActionButton>
        )}

        {finished.length > 1 && state.phase !== "receiving" && (
          <ActionButton className="w-full" disabled={zipping} onClick={() => { setZipping(true); void saveAll(finished).finally(() => setZipping(false)) }}>
            {zipping ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Save all {finished.length} files (ZIP)
          </ActionButton>
        )}
        {state.phase === "done" && state.offered.length > 0 && (
          <p className="text-center text-[11px] text-muted-foreground">Still connected. If the sender adds more files you can <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => getReceiver().request()}>receive the latest list</button>.</p>
        )}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ page */

type Mode = "send" | "receive"

export function P2pSharePage({ route }: { route: WorkspaceRoute }) {
  const [mode, setMode] = React.useState<Mode>("send")
  const [linkCode, setLinkCode] = React.useState<string | null>(null)
  // What came after #join= when it wasn't a code, so the receiver can see and fix it.
  const [brokenLink, setBrokenLink] = React.useState<string | null>(null)

  // Opening a share link joins it straight away; otherwise come back to whatever this tab was doing.
  React.useEffect(() => {
    const readHash = () => {
      const joining = linkedJoinText(window.location.hash)
      const code = joining !== null ? parseShareCode(window.location.hash) : null
      if (code) {
        setMode("receive")
        setLinkCode(code)
        setBrokenLink(null)
        const current = getReceiver().getSnapshot()
        if (current.code !== code) void getReceiver().leave().then(() => getReceiver().join(code))
      } else if (joining !== null) {
        // A cut-off or mistyped link: say so on the Receive side instead of quietly opening Send.
        setMode("receive")
        setLinkCode(null)
        setBrokenLink(joining)
      } else if (getReceiver().getSnapshot().phase !== "idle" && getSender().getSnapshot().phase !== "sharing") {
        setMode("receive")
      }
    }
    readHash()
    window.addEventListener("hashchange", readHash)
    return () => window.removeEventListener("hashchange", readHash)
  }, [])

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} privacy={<PrivacyNote icon={ShieldCheck}>Straight to the other device, encrypted</PrivacyNote>}>
      <div className="mt-8 mb-6 flex justify-center">
        <div className="inline-flex rounded-xl border border-border bg-card/60 p-1" role="group" aria-label="Send or receive">
          {(["send", "receive"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => setMode(option)}
              className={cn("flex h-9 items-center gap-2 rounded-lg px-4 text-[13px]/[18px] font-medium transition-colors", mode === option ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {option === "send" ? <Send className="size-4" aria-hidden="true" /> : <ArrowDownToLine className="size-4" aria-hidden="true" />}
              {option === "send" ? "Send" : "Receive"}
            </button>
          ))}
        </div>
      </div>

      {mode === "send" ? <SendPanel /> : <ReceivePanel key={linkCode ?? (brokenLink !== null ? `broken:${brokenLink}` : "typed")} initialCode={linkCode} brokenLink={brokenLink} />}

      <p className="mx-auto mt-8 flex max-w-2xl items-start gap-2 text-[11px] leading-4 text-muted-foreground">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        Public relays only help the two browsers find each other, using a hash of the code; files travel directly and encrypted. Some office or mobile networks block direct connections; if it can’t connect, try the same Wi-Fi.
      </p>
    </ToolPage>
  )
}

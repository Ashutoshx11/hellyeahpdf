"use client"

import * as React from "react"
import { Camera, FileVideo, History, LoaderCircle, Mic, MonitorUp, Pause, Play, Square, Timer, Trash2, Volume2, X } from "lucide-react"

import { useToolMemory } from "@/lib/workspace/tool-memory"
import { formatBytes } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import { PROJECT_EXTENSION } from "../model/project"
import { acquire, Session, stopStreams, support, type Streams, type Take } from "../lib/recorder"
import { discardTake, unfinishedTakes, type RecoveredTake } from "../lib/takes"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { ProgressBar } from "./ui"
import styles from "./screen-recorder.module.css"

type Options = { mic: boolean; camera: boolean; systemAudio: boolean; countdown: boolean; cameraOnly: boolean }
const DEFAULTS: Options = { mic: true, camera: false, systemAudio: true, countdown: true, cameraOnly: false }

type Phase =
  | { kind: "setup" }
  | { kind: "asking" }
  | { kind: "countdown"; left: number }
  | { kind: "recording" }
  | { kind: "processing"; value: number; label: string }

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

/**
 * Before there's a take: what to record, then the countdown, the live recording with pause, resume and stop, and
 * the take being made ready to edit. Also opens an existing recording or project, and offers to recover a take a
 * crash or reload interrupted.
 */
export function RecordView({ editor, onImport, onOpenProject, onCancel, onNotice, append = false }: {
  editor: ScreenEditor
  onImport: (file: File) => void
  onOpenProject: (file: File) => void
  /** Back to the editor (only when there's a take to go back to). */
  onCancel?: () => void
  onNotice: (text: string, error?: boolean) => void
  /** Add the recording after the project's takes instead of starting over with it. */
  append?: boolean
}) {
  const [options, setOptions] = useToolMemory<Options>("screen-recorder:capture", DEFAULTS)
  const [phase, setPhase] = React.useState<Phase>({ kind: "setup" })
  const [error, setError] = React.useState<string | null>(null)
  const [warnings, setWarnings] = React.useState<string[]>([])
  const [recovered, setRecovered] = React.useState<RecoveredTake | null>(null)
  const [streams, setStreams] = React.useState<Streams | null>(null)
  const [paused, setPaused] = React.useState(false)
  const [seconds, setSeconds] = React.useState(0)
  const [ability] = React.useState(() => (typeof window === "undefined" ? { screen: true, recorder: true, devices: true } : support()))
  const session = React.useRef<Session | null>(null)
  const countdown = React.useRef<number | null>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const screenVideo = React.useRef<HTMLVideoElement>(null)
  const cameraVideo = React.useRef<HTMLVideoElement>(null)

  React.useEffect(() => {
    let live = true
    void unfinishedTakes().then((takes) => { if (live) setRecovered(takes[0] ?? null) })
    return () => { live = false }
  }, [])

  // Leaving the page mid-recording stops the devices (the pieces written so far stay recoverable).
  React.useEffect(() => () => {
    if (countdown.current) window.clearInterval(countdown.current)
    if (session.current && session.current.state !== "stopped") void session.current.stop().catch(() => undefined)
  }, [])

  React.useEffect(() => {
    if (screenVideo.current) screenVideo.current.srcObject = streams?.screen ?? null
    if (cameraVideo.current) cameraVideo.current.srcObject = streams?.camera ?? null
  }, [streams, phase.kind])

  React.useEffect(() => {
    if (phase.kind !== "recording") return
    const timer = window.setInterval(() => setSeconds(session.current?.seconds ?? 0), 250)
    return () => window.clearInterval(timer)
  }, [phase.kind])

  const set = (patch: Partial<Options>) => setOptions((current) => ({ ...current, ...patch }))
  const cameraOnly = options.cameraOnly === true
  const supported = ability.recorder && (cameraOnly ? ability.devices : ability.screen)

  async function finish(take: Take) {
    setPhase({ kind: "processing", value: 0, label: "Preparing the recording" })
    try {
      await editor.adoptTake(take, (value) => setPhase({ kind: "processing", value, label: "Preparing the recording" }), append)
      onCancel?.()
      if (session.current?.storageError) onNotice("Recorded. This browser’s storage was full, so the take wasn’t kept while recording; it’s safe now.", true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The recording couldn’t be prepared.")
      setPhase({ kind: "setup" })
    } finally {
      session.current = null
      setStreams(null)
    }
  }

  async function start() {
    setError(null)
    setWarnings([])
    setPhase({ kind: "asking" })
    let made: Streams
    try {
      made = await acquire({ systemAudio: options.systemAudio, mic: options.mic, camera: options.camera, cameraOnly })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Screen sharing couldn’t start.")
      setPhase({ kind: "setup" })
      return
    }
    setWarnings(made.warnings)
    setStreams(made)
    const recording = new Session(made, editor.keepFiles, () => void stop())
    session.current = recording
    const go = async () => {
      try {
        await recording.start()
        setSeconds(0)
        setPaused(false)
        setPhase({ kind: "recording" })
      } catch {
        stopStreams(made)
        setStreams(null)
        setError("The browser couldn’t start recording these streams.")
        setPhase({ kind: "setup" })
      }
    }
    if (!options.countdown) return void go()
    let left = 3
    setPhase({ kind: "countdown", left })
    countdown.current = window.setInterval(() => {
      left -= 1
      if (left > 0) return setPhase({ kind: "countdown", left })
      window.clearInterval(countdown.current!)
      countdown.current = null
      void go()
    }, 1000)
  }

  async function stop() {
    const recording = session.current
    if (!recording || recording.state === "stopped" || recording.state === "idle") return
    const take = await recording.stop()
    await finish(take)
  }

  async function discard() {
    if (countdown.current) { window.clearInterval(countdown.current); countdown.current = null }
    const recording = session.current
    session.current = null
    if (recording) await recording.discard()
    else stopStreams(streams)
    setStreams(null)
    setPhase({ kind: "setup" })
  }

  function togglePause() {
    const recording = session.current
    if (!recording) return
    if (recording.state === "paused") { recording.resume(); setPaused(false) } else { recording.pause(); setPaused(true) }
  }

  async function recover() {
    if (!recovered) return
    const take = recovered
    setRecovered(null)
    await finish({ id: take.meta.id, blobs: take.blobs, offsets: take.meta.offsets, seconds: 0 })
  }

  if (phase.kind === "countdown" || phase.kind === "recording" || phase.kind === "asking") {
    return (
      <div className={cn(styles.root, "relative flex min-h-[420px] w-full flex-col items-center justify-center overflow-hidden p-4 @4xl:absolute @4xl:inset-0 @4xl:min-h-0")} data-testid="recording">
        {streams && (
          <div className="relative w-full max-w-4xl">
            <video ref={screenVideo} autoPlay muted playsInline className={cn("aspect-video w-full rounded-xl bg-black object-contain shadow-2xl", cameraOnly && "-scale-x-100")} data-testid="live-screen" />
            {streams.camera && <video ref={cameraVideo} autoPlay muted playsInline className="absolute right-4 bottom-4 aspect-square w-[18%] -scale-x-100 rounded-full border-4 border-white object-cover shadow-xl" />}
          </div>
        )}
        {phase.kind === "asking" && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> {cameraOnly ? "Allow the camera in the browser’s prompt…" : "Choose what to share in the browser’s window…"}</p>}
        {phase.kind === "countdown" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[2px]" role="status" aria-live="assertive">
            <span className="text-[120px] leading-none font-semibold text-white tabular-nums drop-shadow-lg" data-testid="countdown">{phase.left}</span>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="absolute top-4 left-1/2 w-[min(92%,560px)] -translate-x-1/2 space-y-1 rounded-xl border border-amber-500/30 bg-card/95 px-3 py-2 text-[11px] leading-5 text-amber-700 shadow-lg dark:text-amber-300" role="status">
            {warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}
        {(phase.kind === "recording" || phase.kind === "countdown") && (
          <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-neutral-900/90 p-1.5 pl-4 text-white shadow-2xl backdrop-blur" role="toolbar" aria-label="Recording">
            <span className={cn("size-2.5 rounded-full bg-red-500", !paused && phase.kind === "recording" && styles.recDot)} aria-hidden="true" />
            <span className="w-14 font-mono text-[13px] tabular-nums" data-testid="rec-time" aria-live="off">{phase.kind === "recording" ? clock(seconds) : "0:00"}</span>
            <span className="mr-1 hidden text-[11px] text-white/60 sm:inline">{paused ? "Paused" : phase.kind === "recording" ? "Recording" : "Starting"}</span>
            <button type="button" disabled={phase.kind !== "recording"} onClick={togglePause} className="flex h-10 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40">
              {paused ? <Play className="size-3.5" fill="currentColor" aria-hidden="true" /> : <Pause className="size-3.5" fill="currentColor" aria-hidden="true" />} {paused ? "Resume" : "Pause"}
            </button>
            <button type="button" disabled={phase.kind !== "recording"} onClick={() => void stop()} className="flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-[12px] font-semibold text-neutral-900 outline-none hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40">
              <Square className="size-3" fill="currentColor" aria-hidden="true" /> Stop
            </button>
            <button type="button" onClick={() => void discard()} aria-label="Discard this take" title="Discard this take" className="flex size-10 items-center justify-center rounded-full text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60">
              <Trash2 className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    )
  }

  if (phase.kind === "processing") {
    return (
      <div className="flex min-h-[320px] w-full flex-col items-center justify-center gap-3 p-6" role="status" aria-live="polite">
        <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
        <p className="text-sm">{phase.label}…</p>
        <div className="w-56"><ProgressBar value={phase.value} label={phase.label} /></div>
      </div>
    )
  }

  const option = (key: keyof Options, label: string, detail: string, Icon: typeof Mic, disabled = false) => (
    <button type="button" role="switch" aria-checked={options[key]} disabled={disabled} onClick={() => set({ [key]: !options[key] })} title={detail}
      className={cn("flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
        options[key] ? "border-foreground/20 bg-foreground/[0.05]" : "border-border hover:bg-foreground/[0.03]")}>
      <Icon className={cn("size-3.5 shrink-0", options[key] ? "text-foreground" : "text-muted-foreground")} aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-medium">{label}</span><span className="block truncate text-[11px] leading-4 text-muted-foreground">{detail}</span></span>
      <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition-colors", options[key] ? "bg-foreground" : "bg-foreground/15")} aria-hidden="true">
        <span className={cn("absolute top-[2px] size-[14px] rounded-full shadow-sm transition-transform", options[key] ? "translate-x-[16px] bg-background" : "translate-x-[2px] bg-white dark:bg-foreground/80")} />
      </span>
    </button>
  )

  /** One of the three ways in: record the screen, record yourself, or open a video. */
  const choice = (Icon: typeof Mic, title: string, detail: string, props: React.ButtonHTMLAttributes<HTMLButtonElement> & { "data-testid": string }, selected?: boolean) => (
    <button type="button" {...props}
      className={cn("group flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left outline-none transition-[background-color,border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring @lg:min-h-[108px] @lg:flex-col @lg:items-start @lg:gap-2",
        selected ? "border-foreground/70 bg-foreground/[0.04] shadow-[0_0_0_1px_var(--foreground)]" : "border-border hover:border-foreground/25 hover:bg-foreground/[0.03]")}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors", selected ? "bg-foreground text-background" : "bg-foreground/[0.06] text-muted-foreground group-hover:text-foreground")}><Icon className="size-4" aria-hidden="true" /></span>
      <span className="min-w-0"><span className="block text-[12px] font-semibold">{title}</span><span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{detail}</span></span>
    </button>
  )

  return (
    <div className={cn(styles.root, "relative flex w-full flex-col items-center px-3 py-6 @4xl:absolute @4xl:inset-0 @4xl:overflow-y-auto @4xl:px-6 @4xl:py-10")} data-testid="record-setup">
      <input ref={fileInput} type="file" accept={`video/*,.mp4,.webm,.mov,.mkv,${PROJECT_EXTENSION},application/zip`} className="sr-only" tabIndex={-1} aria-label="Choose a screen recording or project"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; if (file.name.toLowerCase().endsWith(PROJECT_EXTENSION)) onOpenProject(file); else onImport(file) }} />
      <div className="my-auto w-full max-w-[600px]">
        {recovered && (
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm" role="status" data-testid="recover">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400"><History className="size-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 text-[12px] leading-5"><span className="font-medium">An unfinished recording was found</span><span className="block text-[11px] text-muted-foreground">Started {new Date(recovered.meta.startedAt).toLocaleString()} · {formatBytes(recovered.bytes)}</span></span>
            <span className="flex gap-1.5">
              <button type="button" className="h-11 rounded-lg bg-foreground px-3 text-[12px] font-semibold text-background outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" onClick={() => void recover()}>Recover</button>
              <button type="button" className="h-11 rounded-lg px-3 text-[12px] font-medium text-muted-foreground outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" onClick={() => { void discardTake(recovered.meta.id); setRecovered(null) }}>Discard</button>
            </span>
          </div>
        )}

        <div className="rounded-2xl border border-border bg-card/95 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_60px_-28px_rgba(0,0,0,0.45)] backdrop-blur @lg:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{append ? "Add a take" : "New video"}</p>
              <h2 className="mt-1 text-[15px] font-semibold tracking-tight">{append ? "Record another take" : cameraOnly ? "Record yourself" : "Record your screen"}</h2>
              <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{cameraOnly ? "Just the camera and microphone, for a talking-head clip. Same editor: looks, zooms, captions and cuts." : "A screen, window or tab. Microphone and camera are separate tracks you can edit later."} Nothing is uploaded.</p>
            </div>
            {onCancel && <button type="button" onClick={onCancel} aria-label="Back to the editor" title="Back to the editor" className="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:size-8"><X className="size-4" aria-hidden="true" /></button>}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2 @lg:grid-cols-3">
            <div role="radiogroup" aria-label="What to record" className="contents">
              {choice(MonitorUp, "Record screen", "A screen, window or tab, with your voice", { role: "radio", "aria-checked": !cameraOnly, onClick: () => set({ cameraOnly: false }), "data-testid": "mode-screen" }, !cameraOnly)}
              {choice(Camera, "Record with camera", "Just you: webcam and microphone", { role: "radio", "aria-checked": cameraOnly, onClick: () => set({ cameraOnly: true }), "data-testid": "mode-camera" }, cameraOnly)}
            </div>
            {choice(FileVideo, "Open a video", `MP4, WebM, MOV or a ${PROJECT_EXTENSION} project`, { onClick: () => fileInput.current?.click(), "data-testid": "import" })}
          </div>

          {!supported ? (
            <p className="mt-4 rounded-xl border border-border bg-foreground/[0.03] px-3 py-2.5 text-[12px] leading-5 text-muted-foreground" data-testid="unsupported">
              {cameraOnly && !ability.devices ? "This browser can’t use the camera." : !ability.screen && !cameraOnly ? "This browser can’t record the screen. Phones and tablets don’t allow it; on a computer, use a current Chrome, Edge, Firefox or Safari. “Record with camera” works here." : "This browser can’t record video (MediaRecorder is missing)."} You can still edit a recording you already have.
            </p>
          ) : (
            <>
              <p className="mt-4 mb-2 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase" aria-hidden="true">Record</p>
              <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2">
                {option("mic", "Microphone", "Your voice, as its own track", Mic, !ability.devices)}
                {!cameraOnly && option("camera", "Camera", "A webcam bubble to move and restyle", Camera, !ability.devices)}
                {!cameraOnly && option("systemAudio", "Tab and system audio", "Sound from a shared tab or screen", Volume2)}
                {option("countdown", "Countdown", "Three seconds before it starts", Timer)}
              </div>
              <button type="button" onClick={() => void start()} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-foreground text-[13px] font-semibold text-background shadow-sm outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" data-testid="start-recording">
                <span className="size-2.5 rounded-full bg-red-500" aria-hidden="true" /> Start recording
              </button>
              {!editor.keepFiles && <p className="mt-2 text-[11px] leading-4 text-muted-foreground">“Keep files after reload” is off, so a take is kept only in memory until you save it.</p>}
            </>
          )}
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[11px] leading-5 text-destructive" role="alert" data-testid="record-error">{error}</p>}
        </div>
        <p className="mt-3 text-center"><span className="inline-block rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] leading-4 text-muted-foreground backdrop-blur">Or drop a video or {PROJECT_EXTENSION} project anywhere on the page</span></p>
      </div>
    </div>
  )
}

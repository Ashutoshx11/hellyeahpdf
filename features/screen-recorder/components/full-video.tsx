"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, Clapperboard, FileVideo, Heading, Music2, Plus, Trash2, Upload, Video } from "lucide-react"

import { cn } from "@/lib/utils"

import { curveAt, MAX_DUCK, MAX_FADE, musicPosition, planMusic } from "../model/music"
import type { ScreenProject } from "../model/project"
import { SPLIT_LABEL, type SplitLayout } from "../model/split"
import {
  clipAt, clipsOf, insertClips, MAX_FADE as MAX_CROSSFADE, MAX_TITLE, MIN_TITLE, moveClip, placeClips, removeClip, titleDuration, trimTake, updateClip, type Clip, type TakeClip, type TitleClip, type Transition,
} from "../model/takes"
import { programDuration, segments, sourceToProgram } from "../model/timeline"
import { defaultTitle, TITLE_ANIMATIONS, TITLE_ROLES, type TitleAnimation, type TitleCard, type TitleRole } from "../model/titles"
import { makeId } from "../model/project"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import type { ScreenPlayer } from "../lib/player"
import type { Peaks } from "../worker/protocol"
import { Choice, ColorRow, Section, SliderRow, softButton, SwitchRow, clock, toolButton } from "./ui"
import styles from "./screen-recorder.module.css"

/* ------------------------------------------------------------------ adding */

export function newTitle(role: TitleRole): TitleClip {
  const made = defaultTitle(role)
  return { id: makeId(), kind: "title", duration: made.duration, card: made.card, transition: role === "intro" ? { kind: "cut", duration: 0 } : { kind: "fade", duration: 0.5 } }
}

/** Where a title card of `role` goes: an intro first, an outro last, a section card after the clip at the playhead. */
export function addTitle(doc: ScreenProject, role: TitleRole, time: number): { doc: ScreenProject; id: string } {
  const clip = newTitle(role)
  const placed = placeClips(clipsOf(doc))
  const index = role === "intro" ? 0 : role === "outro" ? placed.length : (clipAt(placed, time)?.index ?? placed.length - 1) + 1
  return { doc: insertClips(doc, [clip], index), id: clip.id }
}

type AddActions = { recordTake: () => void; addVideo: () => void; addTitle: (role: TitleRole) => void; addMusic: () => void }

/** The editor's "Add" menu: another take (recorded or a file), a title card, background music. */
export function AddMenu({ actions, disabled }: { actions: AddActions; disabled?: boolean }) {
  const [open, setOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false) } }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [open])
  const item = (label: string, icon: React.ReactNode, run: () => void, hint?: string) => (
    <button type="button" role="menuitem" className="flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] @4xl:h-8" onClick={() => { setOpen(false); run() }}>
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
    </button>
  )
  return (
    <div ref={root} className="relative">
      <button type="button" className={toolButton} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((value) => !value)} data-testid="add-menu"><Plus className="size-3.5" aria-hidden="true" /> Add</button>
      {open && (
        <div role="menu" aria-label="Add to the video" className="absolute top-full left-0 z-30 mt-1 w-72 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl">
          {item("Record another take", <Video className="size-3.5" />, actions.recordTake)}
          {item("Add a video file", <FileVideo className="size-3.5" />, actions.addVideo, "MP4, WebM, MOV")}
          <div className="my-1 h-px bg-border" />
          {item("Intro card", <Clapperboard className="size-3.5" />, () => actions.addTitle("intro"), "first")}
          {item("Section card", <Heading className="size-3.5" />, () => actions.addTitle("section"), "after playhead")}
          {item("Outro card", <Clapperboard className="size-3.5" />, () => actions.addTitle("outro"), "last")}
          <div className="my-1 h-px bg-border" />
          {item("Background music", <Music2 className="size-3.5" />, actions.addMusic)}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------- clip lane */

type ClipDrag = { id: string; mode: "move" | "in" | "out" | "length"; pointerId: number; startX: number; base: ScreenProject; grab: number; moved: boolean; last: ScreenProject | null; target: number }

/** The takes and title cards in order: drag one to reorder, its ends to trim a take or set a title's length. */
export function ClipLane({ editor, doc, zoom, player, timeAt }: { editor: ScreenEditor; doc: ScreenProject; zoom: number; player: ScreenPlayer | null; timeAt: (clientX: number) => number }) {
  const drag = React.useRef<ClipDrag | null>(null)
  const [moving, setMoving] = React.useState<{ id: string; dx: number; insert: number } | null>(null)
  const placed = placeClips(clipsOf(doc))
  const selected = editor.selection?.lane === "clip" ? editor.selection.id : null

  const begin = (event: React.PointerEvent, id: string, mode: ClipDrag["mode"]) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const base = editor.present ?? doc
    const item = placeClips(clipsOf(base)).find((entry) => entry.clip.id === id)
    if (!item) return
    drag.current = { id, mode, pointerId: event.pointerId, startX: event.clientX, base, grab: timeAt(event.clientX) - item.start, moved: false, last: null, target: item.index }
    editor.select({ lane: "clip", id })
  }

  const move = (event: React.PointerEvent) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    if (!current.moved && Math.abs(event.clientX - current.startX) < 4) return
    current.moved = true
    const at = timeAt(event.clientX)
    const list = placeClips(clipsOf(current.base))
    const item = list.find((entry) => entry.clip.id === current.id)!
    if (current.mode === "move") {
      // The clip goes before the first other clip whose middle is right of the pointer.
      const others = list.filter((entry) => entry.clip.id !== current.id)
      const target = others.filter((entry) => (entry.start + entry.end) / 2 < at).length
      current.target = target
      const insert = target < others.length ? others[target].start : others.at(-1)?.end ?? 0
      setMoving({ id: current.id, dx: (event.clientX - current.startX), insert: insert * zoom })
      return
    }
    const local = at - item.start
    const next = updateClip(current.base, current.id, (clip) => {
      if (clip.kind === "take") return current.mode === "in" ? trimTake(clip, local, clip.out) : trimTake(clip, clip.in, local)
      return current.mode === "length" ? { ...clip, duration: titleDuration(local) } : clip
    })
    current.last = next
    editor.preview(next)
  }

  const end = (event: React.PointerEvent) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    setMoving(null)
    if (!current.moved) {
      const item = placeClips(clipsOf(current.base)).find((entry) => entry.clip.id === current.id)
      if (item && player && (player.time < item.start || player.time >= item.end)) {
        player.pause()
        player.seek(item.start + (item.clip.kind === "take" ? item.clip.in : 0) + 0.001)
      }
      return
    }
    if (current.mode === "move") {
      const from = placeClips(clipsOf(current.base)).findIndex((entry) => entry.clip.id === current.id)
      if (current.target !== from) editor.commit(moveClip(current.base, current.id, current.target))
    } else if (current.last) editor.commit(current.last)
    else editor.preview(null)
  }

  return (
    <>
      {placed.map((item) => {
        const { clip } = item
        const take = clip.kind === "take"
        const kept = take ? { start: item.start + clip.in, end: item.start + clip.out } : { start: item.start, end: item.end }
        const label = take ? clip.name : clip.card.title || TITLE_ROLES.find((role) => role.value === clip.card.role)?.label
        const dragging = moving?.id === clip.id
        return (
          <React.Fragment key={clip.id}>
            {take && <div className={styles.groove} style={{ left: item.start * zoom, width: (item.end - item.start) * zoom }} />}
            <div
              role="button"
              tabIndex={0}
              aria-pressed={selected === clip.id}
              aria-label={`${take ? "Take" : "Title card"} ${item.index + 1}: ${label}, ${clock(kept.start)} to ${clock(kept.end)}`}
              className={cn(styles.take, !take && styles.title)}
              style={{ left: kept.start * zoom, width: Math.max(4, (kept.end - kept.start) * zoom), transform: dragging ? `translateX(${moving.dx}px)` : undefined }}
              data-testid="clip-item"
              data-kind={clip.kind}
              data-index={item.index}
              data-start={kept.start.toFixed(3)}
              data-end={kept.end.toFixed(3)}
              data-dragging={dragging ? "true" : undefined}
              onPointerDown={(event) => begin(event, clip.id, "move")}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onKeyDown={(event) => {
                if (event.key === "Enter") editor.select({ lane: "clip", id: clip.id })
                if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { event.preventDefault(); editor.commit(moveClip(editor.present ?? doc, clip.id, item.index + (event.key === "ArrowLeft" ? -1 : 1))) }
              }}
            >
              {take && <span className={styles.handle} style={{ left: 0 }} onPointerDown={(event) => begin(event, clip.id, "in")} onPointerMove={move} onPointerUp={end} aria-hidden="true" data-testid="clip-in" />}
              {(kept.end - kept.start) * zoom > 30 && <span className="pointer-events-none min-w-0 truncate px-2.5">{take ? "" : "T · "}{label}</span>}
              <span className={styles.handle} style={{ right: 0 }} onPointerDown={(event) => begin(event, clip.id, take ? "out" : "length")} onPointerMove={move} onPointerUp={end} aria-hidden="true" data-testid={take ? "clip-out" : "clip-length"} />
            </div>
            {item.index > 0 && clip.transition.kind === "fade" && <div className={styles.fade} style={{ left: (kept.start - clip.transition.duration / 2) * zoom, width: clip.transition.duration * zoom }} title="Crossfade" />}
          </React.Fragment>
        )
      })}
      {moving && <div className={styles.insert} style={{ left: moving.insert }} aria-hidden="true" />}
    </>
  )
}

/* ------------------------------------------------------------- music lane */

/** The music's waveform under the edit, drawn at the level it will play (fades and ducking), with the gain as a line. */
export function MusicLane({ doc, peaks, zoom, view }: { doc: ScreenProject; peaks: Record<string, Peaks>; zoom: number; view: { left: number; width: number } }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const music = doc.music!
  const data = peaks[music.file.id]
  const plan = React.useMemo(() => {
    const segs = segments(doc)
    return { segs, plan: planMusic(doc, segs, peaks, programDuration(segs)) }
  }, [doc, peaks])
  React.useEffect(() => {
    const element = canvas.current
    if (!element || !plan.plan) return
    const ratio = window.devicePixelRatio || 1
    const height = element.clientHeight
    element.width = Math.round(view.width * ratio)
    element.height = Math.round(height * ratio)
    const context = element.getContext("2d")
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, view.width, height)
    const style = getComputedStyle(element)
    const mid = height / 2
    const line: [number, number][] = []
    let previous = -1
    for (let x = 0; x < view.width; x++) {
      const time = (view.left + x) / zoom
      const program = sourceToProgram(plan.segs, time)
      // A cut part shows nothing: the music runs on under the next kept part.
      if (Math.abs(program - previous) < 1e-9 && x > 0) continue
      previous = program
      const position = musicPosition(music, program)
      if (position === null) continue
      const duck = plan.plan.duck.length ? curveAt(plan.plan.duck, program) : 1
      const gain = Math.min(1, music.volume) * duck * Math.min(1, Math.max(0, Math.min(music.fadeIn ? program / music.fadeIn : 1, music.fadeOut ? (plan.plan.total - program) / music.fadeOut : 1)))
      line.push([x, height - 3 - gain * (height - 6)])
      if (!data) continue
      const bucket = Math.floor(position * data.perSecond)
      const level = Math.max(-(data.min[bucket] ?? 0), data.max[bucket] ?? 0)
      const h = Math.max(1, Math.min(1, level * 1.6) * (height - 6) * Math.max(0.08, gain))
      context.fillStyle = style.color
      context.globalAlpha = 0.5
      context.fillRect(x, mid - h / 2, 1, h)
    }
    context.globalAlpha = 0.9
    context.strokeStyle = style.color
    context.lineWidth = 1.25
    context.beginPath()
    line.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)))
    context.stroke()
  }, [plan, data, music, view, zoom])
  return (
    <div className="relative" style={{ height: "calc(var(--lane) * 1.25)" }}>
      <canvas ref={canvas} className="pointer-events-none absolute top-0 h-full text-[var(--sr-music)]" style={{ left: view.left, width: view.width }} data-testid="music-waveform" data-ready={data ? "true" : "false"} aria-label={`Music: ${music.file.name}, drawn at the level it plays`} role="img" />
    </div>
  )
}

/* ---------------------------------------------------------- clip editor */

function TransitionRows({ value, onChange, first }: { value: Transition; onChange: (value: Transition, live?: boolean) => void; first: boolean }) {
  if (first) return <p className="text-[11px] leading-5 text-muted-foreground">The first clip starts the video.</p>
  return (
    <>
      <Choice<Transition["kind"]> label="From the clip before" value={value.kind} onChange={(kind) => onChange(kind === "cut" ? { kind, duration: 0 } : { kind, duration: value.duration || 0.6 })} options={[{ value: "cut", label: "Cut" }, { value: "fade", label: "Crossfade" }]} />
      {value.kind === "fade" && <SliderRow label="Crossfade length" value={value.duration} min={0.2} max={MAX_CROSSFADE} step={0.1} format={(seconds) => `${seconds.toFixed(1)} s`} onChange={(duration) => onChange({ ...value, duration }, true)} onCommit={(duration) => onChange({ ...value, duration })} />}
    </>
  )
}

/** Editing the selected take or title card. */
export function ClipEditor({ editor, doc, id }: { editor: ScreenEditor; doc: ScreenProject; id: string }) {
  const placed = placeClips(clipsOf(doc))
  const item = placed.find((entry) => entry.clip.id === id)
  if (!item) return null
  const { clip } = item
  const change = (make: (clip: Clip) => Clip, live = false) => {
    const next = updateClip(editor.present ?? doc, id, make)
    if (live) editor.preview(next)
    else editor.commit(next, `clip-${id}`)
  }
  const setCard = (patch: Partial<TitleCard>, live = false) => change((value) => (value.kind === "title" ? { ...value, card: { ...value.card, ...patch } } : value), live)
  const close = () => editor.select(null)
  const move = (by: number) => editor.commit(moveClip(editor.present ?? doc, id, item.index + by))
  const remove = () => {
    if (clip.kind === "take" && placed.filter((entry) => entry.clip.kind === "take").length === 1) return
    editor.commit(removeClip(editor.present ?? doc, id))
    close()
  }
  const lastTake = clip.kind === "take" && placed.filter((entry) => entry.clip.kind === "take").length === 1
  return (
    <div className="flex min-h-0 flex-col" data-testid="clip-editor">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-card/95 px-2 py-2 backdrop-blur">
        <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" aria-label="Back to settings" title="Back (Esc)" onClick={close}><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
        <h2 className="text-[12px] font-semibold">{clip.kind === "take" ? `Take ${placed.filter((entry) => entry.clip.kind === "take").indexOf(item) + 1}` : "Title card"}</h2>
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{clip.kind === "take" ? clock(clip.out - clip.in) : `${clip.duration.toFixed(1)} s`}</span>
        <span className="ml-auto flex items-center">
          <button type="button" className={toolButton} aria-label="Move earlier" title="Move earlier (Alt ←)" disabled={item.index === 0} onClick={() => move(-1)}><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Move later" title="Move later (Alt →)" disabled={item.index === placed.length - 1} onClick={() => move(1)}><ArrowRight className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className="flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none hover:bg-red-500/10 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 dark:hover:text-red-400 @4xl:h-7" onClick={remove} disabled={lastTake} title={lastTake ? "The only take can’t be removed (start a new project instead)" : "Delete (Del)"}>
            <Trash2 className="size-3.5" aria-hidden="true" /> Delete
          </button>
        </span>
      </div>
      <div className="divide-y divide-border/70">
        {clip.kind === "take" ? <TakeRows clip={clip} change={change} /> : (
          <>
            <Section title="Text">
              <Choice<TitleRole> label="Kind" value={clip.card.role} onChange={(role) => setCard({ role })} options={TITLE_ROLES} />
              <label className="block space-y-1.5">
                <span className="text-[11px] text-muted-foreground">Title</span>
                <textarea value={clip.card.title} rows={2} maxLength={200} onChange={(event) => setCard({ title: event.target.value })} data-testid="title-text"
                  className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-2 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-[11px] text-muted-foreground">Subtitle</span>
                <input value={clip.card.subtitle} maxLength={300} onChange={(event) => setCard({ subtitle: event.target.value })} data-testid="title-subtitle"
                  className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" />
              </label>
              <Choice label="Alignment" value={clip.card.align} onChange={(align) => setCard({ align })} options={[{ value: "center", label: "Centred" }, { value: "left", label: "Left" }]} />
              <ColorRow label="Text colour" value={clip.card.color} onChange={(color) => setCard({ color })} swatches={["#ffffff", "#0b0d12", "#f8fafc", "#fde68a", "#a5f3fc", "#fbcfe8"]} />
            </Section>
            <Section title="Look">
              <Choice label="Background" value={clip.card.background.kind} onChange={(kind) => setCard({ background: kind === "look" ? { kind } : { kind, color: "#0b0d12" } })} options={[{ value: "look", label: "Project’s background" }, { value: "solid", label: "Colour" }]} />
              {clip.card.background.kind === "solid" && <ColorRow label="Background colour" value={clip.card.background.color} onChange={(color) => setCard({ background: { kind: "solid", color } })} swatches={["#0b0d12", "#111827", "#ffffff", "#1e3a8a", "#581c87", "#064e3b"]} />}
              <Choice<TitleAnimation> label="Animation" value={clip.card.animation} columns={5} onChange={(animation) => setCard({ animation })} options={TITLE_ANIMATIONS} />
              <SliderRow label="Length" value={clip.duration} min={MIN_TITLE} max={MAX_TITLE} step={0.1} format={(seconds) => `${seconds.toFixed(1)} s`} onChange={(seconds) => change((value) => ({ ...value, duration: titleDuration(seconds) }) as Clip, true)} onCommit={(seconds) => change((value) => ({ ...value, duration: titleDuration(seconds) }) as Clip)} />
            </Section>
          </>
        )}
        <Section title="Transition">
          <TransitionRows first={item.index === 0} value={clip.transition} onChange={(transition, live) => change((value) => ({ ...value, transition }), live)} />
        </Section>
      </div>
    </div>
  )
}

function TakeRows({ clip, change }: { clip: TakeClip; change: (make: (clip: Clip) => Clip, live?: boolean) => void }) {
  const screen = clip.sources.screen
  return (
    <Section title="Take">
      <label className="block space-y-1.5">
        <span className="text-[11px] text-muted-foreground">Name</span>
        <input value={clip.name} maxLength={120} onChange={(event) => change((value) => ({ ...value, name: event.target.value }) as Clip)}
          className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" />
      </label>
      <p className="text-[11px] leading-5 text-muted-foreground">{screen.width} × {screen.height} · {clock(screen.duration)}{clip.sources.camera ? " · camera" : ""}{clip.sources.mic ? " · microphone" : ""}</p>
      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">Kept {clock(clip.in)}–{clock(clip.out)}</p>
      <p className="text-[11px] leading-5 text-muted-foreground">Drag the take’s ends on the clip lane to trim it, or the take itself to move it. Zooms, notes and cuts move with it.</p>
    </Section>
  )
}

/* --------------------------------------------------------- camera layout */

type CameraMode = "hidden" | SplitLayout

/** A stretch on the Camera lane: the camera hidden, or the screen and camera split side by side or stacked. */
export function CameraModeChoice({ editor, doc, lane, id }: { editor: ScreenEditor; doc: ScreenProject; lane: "camera" | "layout"; id: string }) {
  const split = lane === "layout" ? doc.cameraLayouts?.find((item) => item.id === id) : undefined
  const range = split ?? doc.cameraHidden.find((item) => item.id === id)
  if (!range) return null
  const mode: CameraMode = split ? split.layout : "hidden"
  const set = (next: CameraMode) => {
    if (next === mode) return
    const plain = { id: range.id, start: range.start, end: range.end }
    editor.commit((value) => ({
      ...value,
      cameraHidden: next === "hidden" ? [...value.cameraHidden.filter((item) => item.id !== id), plain].sort((a, b) => a.start - b.start) : value.cameraHidden.filter((item) => item.id !== id),
      cameraLayouts: next === "hidden" ? (value.cameraLayouts ?? []).filter((item) => item.id !== id) : [...(value.cameraLayouts ?? []).filter((item) => item.id !== id), { ...plain, layout: next }].sort((a, b) => a.start - b.start),
    }))
    editor.select({ lane: next === "hidden" ? "camera" : "layout", id })
  }
  return (
    <Section title="Camera here">
      <Choice<CameraMode> label="Layout" hideLabel value={mode} onChange={set} options={[{ value: "hidden", label: "Hidden" }, { value: "side", label: SPLIT_LABEL.side }, { value: "stack", label: SPLIT_LABEL.stack }]} />
      <p className="text-[11px] leading-5 text-muted-foreground">{mode === "hidden" ? "The camera fades out for this part." : mode === "side" ? "The screen and the camera sit side by side for this part, then go back to the bubble." : "The screen sits above the camera for this part (made for 9:16), then goes back to the bubble."} Drag its ends on the timeline.</p>
    </Section>
  )
}

/* ----------------------------------------------------------- music panel */

export function MusicPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  const music = doc.music
  const choose = (file: File) => {
    setBusy(true)
    editor.addMusic(file).catch((error: unknown) => onNotice(error instanceof Error ? error.message : "That sound file couldn’t be used.", true)).finally(() => setBusy(false))
  }
  const picker = <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.webm" className="sr-only" tabIndex={-1} aria-label="Choose a music file" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) choose(file) }} />
  if (!music) {
    return (
      <Section title="Music">
        {picker}
        <p className="text-[11px] leading-5 text-muted-foreground">Add your own track under the whole video. It fades in and out, loops to fit, and gets quieter while you speak.</p>
        <button type="button" className={softButton} disabled={busy} onClick={() => input.current?.click()} data-testid="add-music"><Music2 className="size-3.5" aria-hidden="true" /> {busy ? "Adding…" : "Add music"}</button>
      </Section>
    )
  }
  const base = () => editor.present ?? doc
  const live = (patch: Partial<typeof music>) => editor.preview({ ...base(), music: { ...base().music!, ...patch } })
  const set = (patch: Partial<typeof music>) => editor.commit((value) => (value.music ? { ...value, music: { ...value.music, ...patch } } : value), "music")
  const duck = music.duck
  return (
    <>
      <Section title="Music" action={<span className="max-w-36 truncate text-[10px] text-muted-foreground" data-testid="music-name">{music.file.name}</span>}>
        {picker}
        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">{clock(music.file.duration)}</p>
        <SliderRow label="Volume" value={Math.round(music.volume * 100)} min={0} max={150} step={5} format={(value) => `${value}%`} onChange={(value) => live({ volume: value / 100 })} onCommit={(value) => set({ volume: value / 100 })} />
        <SliderRow label="Fade in" value={music.fadeIn} min={0} max={MAX_FADE} step={0.5} format={(value) => `${value.toFixed(1)} s`} onChange={(fadeIn) => live({ fadeIn })} onCommit={(fadeIn) => set({ fadeIn })} />
        <SliderRow label="Fade out" value={music.fadeOut} min={0} max={MAX_FADE} step={0.5} format={(value) => `${value.toFixed(1)} s`} onChange={(fadeOut) => live({ fadeOut })} onCommit={(fadeOut) => set({ fadeOut })} />
        <SwitchRow label="Loop to fit the video" checked={music.loop} onChange={(loop) => set({ loop })} />
        <div className="flex gap-2">
          <button type="button" className={softButton} disabled={busy} onClick={() => input.current?.click()}><Upload className="size-3.5" aria-hidden="true" /> Replace</button>
          <button type="button" className={softButton} onClick={() => editor.commit((value) => ({ ...value, music: null }))}><Trash2 className="size-3.5" aria-hidden="true" /> Remove</button>
        </div>
      </Section>
      <Section title="Ducking">
        <SwitchRow label="Quieter while you speak" checked={duck.on} onChange={(on) => set({ duck: { ...duck, on } })} />
        {duck.on && (
          <>
            <SliderRow label="Amount" value={duck.amount} min={3} max={MAX_DUCK} step={1} format={(value) => `−${value} dB`} onChange={(amount) => live({ duck: { ...duck, amount } })} onCommit={(amount) => set({ duck: { ...duck, amount } })} />
            <SliderRow label="Attack" value={duck.attack} min={0.05} max={2} step={0.05} format={(value) => `${value.toFixed(2)} s`} onChange={(attack) => live({ duck: { ...duck, attack } })} onCommit={(attack) => set({ duck: { ...duck, attack } })} />
            <SliderRow label="Release" value={duck.release} min={0.1} max={3} step={0.05} format={(value) => `${value.toFixed(2)} s`} onChange={(release) => live({ duck: { ...duck, release } })} onCommit={(release) => set({ duck: { ...duck, release } })} />
            <p className="text-[11px] leading-5 text-muted-foreground">Listens to each take’s microphone (or its own sound when it has none). The music is already down when you start talking and comes back after a pause. The Music lane shows the level.</p>
          </>
        )}
      </Section>
    </>
  )
}

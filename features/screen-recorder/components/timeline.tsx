"use client"

import * as React from "react"
import { Columns2, Gauge, ImagePlus, Maximize2, Minus, MousePointerClick, MoveUpRight, Pause, Play, Plus, Scissors, SkipBack, Sparkles, Type, VideoOff, ZoomIn } from "lucide-react"

import { cn } from "@/lib/utils"

import { addCut, mergeRanges, placeRange, playsNone, programDuration, segments, sourceToProgram, trimmedRanges, type Segment } from "../model/timeline"
import type { Range, ScreenProject, Source } from "../model/project"
import { SPLIT_LABEL } from "../model/split"
import { clipCuts, clipsOf, hasClips, isTake, placeClips, placedSources } from "../model/takes"
import type { Lane, ScreenEditor } from "../hooks/use-screen-editor"
import type { ScreenPlayer } from "../lib/player"
import type { Peaks } from "../worker/protocol"
import { ClipLane, MusicLane } from "./full-video"
import { clock, toolButton } from "./ui"
import { useShortcuts } from "../hooks/use-shortcuts"
import { actionFor, ariaShortcut, formatBinding, type ShortcutAction } from "../lib/shortcuts"
import styles from "./screen-recorder.module.css"

export type TimelineActions = {
  addZoom: () => void
  suggestZooms: () => void
  suggesting: boolean
  addCut: () => void
  addSpeed: () => void
  addText: () => void
  addArrow: () => void
  addImage: () => void
  addClick: () => void
  suggestClicks: () => void
  findingClicks: boolean
  hideCamera: () => void
  splitCamera: () => void
}

const noop = () => () => undefined
const zero = () => 0
const no = () => false

export function usePlayhead(player: ScreenPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getTime ?? zero, zero)
}
export function usePlaying(player: ScreenPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getPlaying ?? no, no)
}

const MIN_ZOOM = 8
const MAX_ZOOM = 600
const GUTTER = 72
const SNAP_PX = 7
const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

function ticks(from: number, to: number, zoom: number) {
  const major = STEPS.find((step) => step * zoom >= 70) ?? 600
  const minors = major * zoom >= 140 ? 10 : major * zoom >= 70 ? 5 : 2
  const minor = major / minors
  const list: { time: number; major: boolean }[] = []
  for (let index = Math.max(0, Math.floor(from / minor)); index <= Math.ceil(to / minor) && list.length < 1500; index++) list.push({ time: Math.round(index * minor * 1000) / 1000, major: index % minors === 0 })
  return { major, list }
}

function rulerLabel(time: number, step: number) {
  const minutes = Math.floor(time / 60)
  const seconds = time - minutes * 60
  return step >= 1 ? `${minutes}:${String(Math.round(seconds)).padStart(2, "0")}` : `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`
}

type LaneList = { list: Range[]; set: (doc: ScreenProject, list: Range[]) => ScreenProject; solid: boolean }

function laneList(doc: ScreenProject, lane: Lane): LaneList {
  switch (lane) {
    case "zoom": return { list: doc.zooms, set: (value, list) => ({ ...value, zooms: list as ScreenProject["zooms"] }), solid: true }
    case "speed": return { list: doc.speeds, set: (value, list) => ({ ...value, speeds: list as ScreenProject["speeds"] }), solid: true }
    case "cut": return { list: doc.cuts, set: (value, list) => ({ ...value, cuts: list }), solid: false }
    case "camera": return { list: doc.cameraHidden, set: (value, list) => ({ ...value, cameraHidden: list }), solid: true }
    case "annotation": return { list: doc.annotations, set: (value, list) => ({ ...value, annotations: list as ScreenProject["annotations"] }), solid: false }
    case "layout": return { list: doc.cameraLayouts ?? [], set: (value, list) => ({ ...value, cameraLayouts: list as NonNullable<ScreenProject["cameraLayouts"]> }), solid: true }
    case "click": return { list: doc.clicks ?? [], set: (value, list) => ({ ...value, clicks: list as NonNullable<ScreenProject["clicks"]> }), solid: false }
    // Clips have their own lane (ClipLane).
    case "clip": return { list: [], set: (value) => value, solid: false }
  }
}

type Drag = {
  kind: "item" | "trim"
  lane: Lane | null
  id: string
  mode: "move" | "start" | "end"
  pointerId: number
  startX: number
  base: ScreenProject
  grab: number
  moved: boolean
  last: ScreenProject | null
}

/** Annotations that overlap in time go on separate rows of their lane. */
function rows(items: Range[]) {
  const ends: number[] = []
  const row = new Map<string, number>()
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    let index = ends.findIndex((end) => end <= item.start + 1e-6)
    if (index < 0) { index = ends.length; ends.push(0) }
    ends[index] = item.end
    row.set(item.id, index)
  }
  return { row, count: Math.max(1, ends.length) }
}

const TIMELINE_ACTIONS: ShortcutAction[] = ["timelineZoomIn", "timelineZoomOut", "timelineFit"]

export function Timeline({ editor, doc, player, actions }: { editor: ScreenEditor; doc: ScreenProject; player: ScreenPlayer | null; actions: TimelineActions }) {
  const shortcuts = useShortcuts()
  const keyOf = (action: ShortcutAction) => formatBinding(shortcuts[action])
  const ariaOf = (action: ShortcutAction) => ariaShortcut(shortcuts[action])
  const scroller = React.useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = React.useState(40)
  const [view, setView] = React.useState({ left: 0, width: 800 })
  const [guide, setGuide] = React.useState<number | null>(null)
  const drag = React.useRef<Drag | null>(null)
  const fitted = React.useRef<string | null>(null)
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const multi = hasClips(doc)
  const duration = multi ? doc.trim.end : doc.sources.screen?.duration ?? 0
  const program = programDuration(segmentsOf(doc))
  const { commit, preview, select, selection } = editor

  // Fit the whole recording when a new one opens, and keep the view size up to date.
  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      setView({ left: element.scrollLeft, width: element.clientWidth })
      const key = multi ? "clips" : `${doc.sources.screen?.id}`
      if (fitted.current !== key && duration > 0 && element.clientWidth > 0) {
        fitted.current = key
        setZoom(clampZoom((element.clientWidth - 24) / duration))
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [doc.sources.screen?.id, duration, multi])

  // Follow the playhead while playing.
  React.useEffect(() => {
    const element = scroller.current
    if (!playing || !element) return
    const x = time * zoom
    if (x < element.scrollLeft || x > element.scrollLeft + element.clientWidth - 40) element.scrollLeft = Math.max(0, x - 40)
  }, [time, zoom, playing])

  const timeAt = (clientX: number) => {
    const element = scroller.current!
    const rect = element.getBoundingClientRect()
    return Math.max(0, Math.min(duration, (clientX - rect.left + element.scrollLeft) / zoom))
  }

  const zoomTo = (next: number, anchor?: number) => {
    const element = scroller.current
    const target = clampZoom(next)
    if (!element) return setZoom(target)
    const at = anchor ?? element.clientWidth / 2
    const t = (element.scrollLeft + at) / zoom
    setZoom(target)
    requestAnimationFrame(() => { element.scrollLeft = Math.max(0, t * target - at) })
  }
  const fit = () => {
    const element = scroller.current
    if (element && duration > 0) { setZoom(clampZoom((element.clientWidth - 24) / duration)); element.scrollLeft = 0 }
  }

  // Ctrl/⌘ + wheel zooms around the pointer (non-passive so the page doesn't zoom).
  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      zoomTo(zoom * Math.exp(-event.deltaY * 0.002), event.clientX - rect.left)
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  })

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("[data-testid=shortcuts-dialog]")) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) return
      const action = actionFor(event, shortcuts, TIMELINE_ACTIONS)
      if (action === "timelineZoomIn") { event.preventDefault(); zoomTo(zoom * 1.4) }
      else if (action === "timelineZoomOut") { event.preventDefault(); zoomTo(zoom / 1.4) }
      else if (action === "timelineFit") { event.preventDefault(); fit() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  /** Edges to snap to: the playhead, the trim, and every other item's ends. */
  const snapTargets = (base: ScreenProject, skip: string) => {
    const edges = [0, duration, base.trim.start, base.trim.end, player?.time ?? 0]
    for (const placed of placeClips(clipsOf(base))) edges.push(placed.start, placed.end)
    for (const lane of ["zoom", "speed", "cut", "camera", "layout", "annotation", "click"] as Lane[]) for (const item of laneList(base, lane).list) if (item.id !== skip) edges.push(item.start, item.end)
    return edges
  }
  const snap = (value: number, targets: number[]) => {
    let best: number | null = null
    for (const target of targets) if (Math.abs(target - value) * zoom <= SNAP_PX && (best === null || Math.abs(target - value) < Math.abs(best - value))) best = target
    return best
  }

  function begin(event: React.PointerEvent, kind: Drag["kind"], lane: Lane | null, id: string, mode: Drag["mode"], start: number) {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { kind, lane, id, mode, pointerId: event.pointerId, startX: event.clientX, base: editor.present ?? doc, grab: timeAt(event.clientX) - start, moved: false, last: null }
    if (lane) select({ lane, id })
  }

  function move(event: React.PointerEvent) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    if (!current.moved && Math.abs(event.clientX - current.startX) < 3) return
    current.moved = true
    const at = timeAt(event.clientX)
    const base = current.base
    const targets = snapTargets(base, current.id)
    let next: ScreenProject
    let guideAt: number | null = null
    if (current.kind === "trim") {
      const snapped = snap(at, targets)
      const value = snapped ?? at
      guideAt = snapped
      next = current.mode === "start"
        ? { ...base, trim: { ...base.trim, start: Math.max(0, Math.min(value, base.trim.end - 0.2)) } }
        : { ...base, trim: { ...base.trim, end: Math.min(duration, Math.max(value, base.trim.start + 0.2)) } }
    } else {
      const { list, set, solid } = laneList(base, current.lane!)
      const item = list.find((range) => range.id === current.id)
      if (!item) return
      let start = item.start
      let end = item.end
      if (current.mode === "move") {
        start = at - current.grab
        const length = item.end - item.start
        const snapStart = snap(start, targets)
        const snapEnd = snap(start + length, targets)
        if (snapStart !== null && (snapEnd === null || Math.abs(snapStart - start) <= Math.abs(snapEnd - start - length))) { start = snapStart; guideAt = snapStart }
        else if (snapEnd !== null) { start = snapEnd - length; guideAt = snapEnd }
        end = start + length
      } else {
        const snapped = snap(at, targets)
        guideAt = snapped
        if (current.mode === "start") start = snapped ?? at
        else end = snapped ?? at
      }
      next = set(base, placeRange(list, current.id, start, end, { min: 0, max: duration, solid }))
    }
    setGuide(guideAt)
    current.last = next
    preview(next)
  }

  function end(event: React.PointerEvent) {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    drag.current = null
    setGuide(null)
    if (current.moved && current.last) {
      let next = current.last
      // Cuts that now overlap become one.
      if (current.lane === "cut") next = { ...next, cuts: mergeCuts(next.cuts) }
      commit(next)
    } else {
      preview(null)
      if (current.kind === "trim") return
      // A click on an item selects it and moves the playhead into it.
      const item = laneList(current.base, current.lane!).list.find((range) => range.id === current.id)
      if (item && player && (player.time < item.start || player.time > item.end)) { player.pause(); player.seek(item.start + 0.001) }
    }
  }

  function scrub(event: React.PointerEvent) {
    if (!player || event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    player.pause()
    player.seek(timeAt(event.clientX))
  }

  const width = Math.max(view.width, duration * zoom + 48)
  const { major, list: tickList } = ticks(view.left / zoom, (view.left + view.width) / zoom, zoom)
  const notes = rows(doc.annotations)
  const clicks = doc.clicks ?? []
  const clickRows = rows(clicks)
  const takes = placeClips(clipsOf(doc)).filter(isTake)
  const cameras = takes.flatMap((item) => placedSources(item).filter((source) => source.kind === "camera"))
  const hasCamera = cameras.length > 0
  const hasAudio = audioSourcesOf(doc).length > 0
  const selected = (lane: Lane, id: string) => selection?.lane === lane && selection.id === id

  const pill = (lane: Lane, item: Range, className: string, label: React.ReactNode, title: string, extra?: React.CSSProperties) => (
    <div
      key={item.id}
      role="button"
      tabIndex={0}
      aria-pressed={selected(lane, item.id)}
      aria-label={`${title}, ${clock(item.start)} to ${clock(item.end)}${playsNone(doc, item) ? ", trimmed off" : ""}`}
      data-lane={lane}
      data-id={item.id}
      data-start={item.start.toFixed(3)}
      data-end={item.end.toFixed(3)}
      data-plays={playsNone(doc, item) ? "false" : undefined}
      className={cn(styles.pill, className)}
      style={{ left: item.start * zoom, width: Math.max(2, (item.end - item.start) * zoom), ...extra }}
      onPointerDown={(event) => begin(event, "item", lane, item.id, "move", item.start)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(event) => { if (event.key === "Enter") select({ lane, id: item.id }) }}
    >
      <span className={styles.handle} style={{ left: 0 }} onPointerDown={(event) => begin(event, "item", lane, item.id, "start", item.start)} onPointerMove={move} onPointerUp={end} aria-hidden="true" />
      {(item.end - item.start) * zoom > 34 && <span className="min-w-0 truncate">{label}</span>}
      <span className={styles.handle} style={{ right: 0 }} onPointerDown={(event) => begin(event, "item", lane, item.id, "end", item.start)} onPointerMove={move} onPointerUp={end} aria-hidden="true" />
    </div>
  )

  const laneLabels: { id: string; label: string; rows: number; tone: string }[] = [
    { id: "clip", label: multi ? "Clips" : "Clip", rows: 1, tone: styles.clipTone },
    { id: "zoom", label: "Zoom", rows: 1, tone: styles.zoom },
    { id: "speed", label: "Speed", rows: 1, tone: styles.speed },
    ...(hasCamera ? [{ id: "camera", label: "Camera", rows: 1, tone: styles.camera }] : []),
    { id: "note", label: "Notes", rows: notes.count, tone: styles.note },
    { id: "click", label: "Clicks", rows: clickRows.count, tone: styles.click },
    ...(hasAudio ? [{ id: "audio", label: "Sound", rows: 1, tone: styles.audio }] : []),
    ...(doc.music ? [{ id: "music", label: "Music", rows: 1, tone: styles.music }] : []),
  ]

  /** What an empty lane is for, with its shortcut. */
  const empty = (text: React.ReactNode) => <span className={styles.hint} style={{ left: view.left + 12 }}>{text}</span>
  const key = (action: ShortcutAction) => <kbd className={styles.key}>{keyOf(action)}</kbd>
  const laneDown = (event: React.PointerEvent) => { if (event.target === event.currentTarget) { select(null); scrub(event) } }
  const tool = (label: string, icon: React.ReactNode, run: () => void, title: string, action?: ShortcutAction, disabled?: boolean) => (
    <button type="button" className={toolButton} onClick={run} disabled={disabled} aria-label={label} title={action ? `${title} (${keyOf(action)})` : title} aria-keyshortcuts={action ? ariaOf(action) : undefined}>
      {icon}<span className="hidden @[68rem]:inline" aria-hidden="true">{label}</span>
    </button>
  )
  const divider = <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />

  return (
    <div className={cn(styles.root, "flex min-h-0 flex-col border-t border-border bg-card select-none")} data-testid="timeline">
      {/* One row side by side: tools on the left, transport and timeline zoom on the right. Stacked: transport first, tools scroll sideways. */}
      <div className="flex flex-wrap items-center gap-x-2 border-b border-border px-2 py-1 @4xl:flex-nowrap">
        <div className="order-2 -mx-2 flex w-[calc(100%+16px)] min-w-0 items-center gap-0.5 overflow-x-auto border-t border-border py-1 pr-8 pl-2 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] @4xl:order-none @4xl:[mask-image:none] @4xl:mx-0 @4xl:w-auto @4xl:flex-none @4xl:overflow-visible @4xl:border-t-0 @4xl:p-0" role="toolbar" aria-label="Add to the timeline">
          {tool("Zoom", <ZoomIn className="size-3.5" aria-hidden="true" />, actions.addZoom, "Zoom at the playhead", "addZoom")}
          {tool(actions.suggesting ? "Looking…" : "Suggest zooms", <Sparkles className="size-3.5" aria-hidden="true" />, actions.suggestZooms, "Suggest zooms where the picture changes (typing, menus, panels)", undefined, actions.suggesting)}
          {divider}
          {tool("Cut", <Scissors className="size-3.5" aria-hidden="true" />, actions.addCut, "Cut 2 seconds at the playhead", "addCut")}
          {tool("Speed", <Gauge className="size-3.5" aria-hidden="true" />, actions.addSpeed, "Change the speed from the playhead", "addSpeed")}
          {divider}
          {tool("Text", <Type className="size-3.5" aria-hidden="true" />, actions.addText, "Text at the playhead", "addText")}
          {tool("Arrow", <MoveUpRight className="size-3.5" aria-hidden="true" />, actions.addArrow, "Arrow at the playhead", "addArrow")}
          {tool("Image", <ImagePlus className="size-3.5" aria-hidden="true" />, actions.addImage, "Image at the playhead")}
          {tool("Click", <MousePointerClick className="size-3.5" aria-hidden="true" />, actions.addClick, "Click effect at the playhead", "addClick")}
          {hasCamera && divider}
          {hasCamera && tool("Hide camera", <VideoOff className="size-3.5" aria-hidden="true" />, actions.hideCamera, "Hide the camera from the playhead")}
          {hasCamera && tool("Split screen", <Columns2 className="size-3.5" aria-hidden="true" />, actions.splitCamera, "Screen and camera side by side from the playhead (stacked in 9:16)")}
        </div>
        <div className="order-1 flex shrink-0 items-center gap-1 @4xl:order-none @4xl:ml-auto">
          <button type="button" className={toolButton} aria-label="Back to the start" title={`Back to the start (${keyOf("goStart")})`} onClick={() => { player?.pause(); player?.seek(doc.trim.start) }}><SkipBack className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card @4xl:size-8" aria-label={playing ? "Pause" : "Play"} title={`Play or pause (${keyOf("playPause")})`} onClick={() => player?.toggle()} data-testid="play">
            {playing ? <Pause className="size-3.5" fill="currentColor" aria-hidden="true" /> : <Play className="ml-0.5 size-3.5" fill="currentColor" aria-hidden="true" />}
          </button>
          <span className="px-2 font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums" data-testid="timecode">
            <span className="text-foreground">{clock(sourceToProgram(segmentsOf(doc), time))}</span> / {clock(program)}
          </span>
        </div>
        <div className="order-1 ml-auto flex shrink-0 items-center gap-0.5 @4xl:order-none @4xl:ml-0 @4xl:border-l @4xl:border-border @4xl:pl-1.5">
          <button type="button" className={toolButton} aria-label="Zoom the timeline out" title={`Zoom out (${keyOf("timelineZoomOut")})`} onClick={() => zoomTo(zoom / 1.4)}><Minus className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Zoom the timeline in" title={`Zoom in (${keyOf("timelineZoomIn")})`} onClick={() => zoomTo(zoom * 1.4)}><Plus className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Fit the timeline" title={`Fit (${keyOf("timelineFit")})`} onClick={fit}><Maximize2 className="size-3.5" aria-hidden="true" /></button>
        </div>
      </div>

      <div className="flex min-h-0 [--lane:44px] [--ruler:32px] @4xl:[--lane:30px] @4xl:[--ruler:24px]">
        <div className="shrink-0 border-r border-border bg-card" style={{ width: GUTTER }} aria-hidden="true">
          <div className="h-8 border-b border-border @4xl:h-6" />
          {laneLabels.map((lane) => (
            <div key={lane.id} className={cn(styles.laneLabel, lane.tone)} style={{ height: `calc(var(--lane) * ${lane.rows})` }}>{lane.label}</div>
          ))}
        </div>
        <div
          ref={scroller}
          className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
          onScroll={(event) => setView({ left: event.currentTarget.scrollLeft, width: event.currentTarget.clientWidth })}
          data-testid="timeline-scroller"
          data-zoom={zoom}
        >
          <div className="relative" style={{ width }}>
            <div
              className="relative h-8 cursor-text touch-none border-b border-border select-none @4xl:h-6"
              onPointerDown={scrub}
              onPointerMove={(event) => { if (event.buttons & 1) scrub(event) }}
              role="slider"
              tabIndex={0}
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={Number(time.toFixed(2))}
              aria-valuetext={`${clock(time)} of the recording`}
              data-testid="time-ruler"
            >
              {tickList.map((tick) => (
                <span key={tick.time} className={cn(styles.tick, tick.major && styles.tickMajor)} style={{ left: tick.time * zoom }}>
                  {tick.major && <span className={cn("absolute bottom-2 font-mono text-[11px] leading-none whitespace-nowrap text-muted-foreground tabular-nums", tick.time === 0 ? "left-2.5" : "left-1")} data-ruler-label={tick.time}>{rulerLabel(tick.time, major)}</span>}
                </span>
              ))}
            </div>

            <div className="relative" onPointerDown={laneDown}>
              {/* Clip: the whole recording as a groove, the kept part as the card, cuts hatched on top. */}
              <div className={styles.lane} onPointerDown={laneDown}>
                {multi ? <ClipLane editor={editor} doc={doc} zoom={zoom} player={player} timeAt={timeAt} /> : <><div className={styles.groove} style={{ left: 0, width: duration * zoom }} />
                <div className={styles.clip} style={{ left: doc.trim.start * zoom, width: Math.max(2, (doc.trim.end - doc.trim.start) * zoom) }} data-testid="clip" data-start={doc.trim.start.toFixed(3)} data-end={doc.trim.end.toFixed(3)}
                  onPointerDown={(event) => { select(null); scrub(event) }} onPointerMove={(event) => { if (event.buttons & 1 && !drag.current) scrub(event) }}>
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex max-w-full items-center truncate pr-6 text-[11px] font-semibold" style={{ left: Math.max(12, view.left - doc.trim.start * zoom + 12) }}>{doc.sources.screen?.name}</span>
                  <span className={styles.handle} style={{ left: 0 }} role="slider" aria-label="Trim start" aria-valuenow={doc.trim.start} tabIndex={-1} onPointerDown={(event) => begin(event, "trim", null, "trim", "start", doc.trim.start)} onPointerMove={move} onPointerUp={end} data-testid="trim-start" />
                  <span className={styles.handle} style={{ right: 0 }} role="slider" aria-label="Trim end" aria-valuenow={doc.trim.end} tabIndex={-1} onPointerDown={(event) => begin(event, "trim", null, "trim", "end", doc.trim.start)} onPointerMove={move} onPointerUp={end} data-testid="trim-end" />
                </div></>}
                {doc.cuts.map((cut) => pill("cut", cut, styles.cut, "Cut", "Cut"))}
              </div>

              <div className={styles.lane} onPointerDown={laneDown} onDoubleClick={(event) => { if (event.target === event.currentTarget) { player?.seek(timeAt(event.clientX)); actions.addZoom() } }}>
                {doc.zooms.length ? doc.zooms.map((item) => pill("zoom", item, styles.zoom, `${item.scale}×`, `Zoom ${item.scale}×`)) : empty(<>Press {key("addZoom")} or double-click to zoom in</>)}
              </div>

              <div className={styles.lane} onPointerDown={laneDown}>
                {doc.speeds.length ? doc.speeds.map((item) => pill("speed", item, styles.speed, `${item.speed}×`, `Speed ${item.speed}×`)) : empty(<>Normal speed · {key("addSpeed")} to speed up a stretch</>)}
              </div>

              {hasCamera && (
                <div className={styles.lane} onPointerDown={laneDown}>
                  {cameras.map((camera: Source) => <div key={camera.id} className={cn(styles.clip, "pointer-events-none")} style={{ left: Math.max(0, camera.offset) * zoom, width: Math.min(duration - Math.max(0, camera.offset), camera.duration) * zoom, background: "color-mix(in oklab, var(--sr-camera) 45%, var(--card))", boxShadow: "none", opacity: doc.style.camera.visible ? 1 : 0.4 }} />)}
                  {doc.cameraHidden.map((item) => pill("camera", item, styles.hidden, "Hidden", "Camera hidden"))}
                  {(doc.cameraLayouts ?? []).map((item) => pill("layout", item, styles.split, SPLIT_LABEL[item.layout], `Split screen, ${SPLIT_LABEL[item.layout].toLowerCase()}`))}
                </div>
              )}

              <div className={styles.lane} style={{ height: `calc(var(--lane) * ${notes.count})` }} onPointerDown={laneDown}>
                {doc.annotations.length ? doc.annotations.map((item) => pill("annotation", item, styles.note, item.kind === "text" ? item.text.split("\n")[0] || "Text" : item.kind === "arrow" ? "Arrow" : doc.images[item.assetId]?.name ?? "Image", item.kind === "text" ? "Text" : item.kind === "arrow" ? "Arrow" : "Image", { top: `calc(var(--lane) * ${notes.row.get(item.id) ?? 0} + 3px)`, bottom: "auto", height: "calc(var(--lane) - 8px)" })) : empty(<>{key("addText")} for text, {key("addArrow")} for an arrow</>)}
              </div>

              <div className={styles.lane} style={{ height: `calc(var(--lane) * ${clickRows.count})` }} onPointerDown={laneDown} data-testid="click-lane">
                {clicks.length ? clicks.map((item, index) => pill("click", item, styles.click, `${index + 1}`, `Click ${index + 1}`, { top: `calc(var(--lane) * ${clickRows.row.get(item.id) ?? 0} + 3px)`, bottom: "auto", height: "calc(var(--lane) - 8px)" })) : empty(<>{key("addClick")} adds a click effect where you clicked</>)}
              </div>

              {hasAudio && <AudioLane doc={doc} peaks={editor.peaks} zoom={zoom} view={view} />}
              {doc.music && <MusicLane doc={doc} peaks={editor.peaks} zoom={zoom} view={view} />}
            </div>

            {/* The trimmed-off parts, shaded over every lane so a zoom or note left there reads as not playing. */}
            {trimmedRanges(doc, duration).map((range) => (
              <div key={`${range.start}`} className={styles.trimmed} style={{ left: range.start * zoom, width: (range.end - range.start) * zoom }} data-testid="trimmed" aria-hidden="true">
                {(range.end - range.start) * zoom >= 64 && <span>Trimmed</span>}
              </div>
            ))}
            <Playhead x={time * zoom} time={time} />
            {guide !== null && <div className={styles.guide} style={{ left: guide * zoom }} aria-hidden="true" />}
          </div>
        </div>
      </div>
    </div>
  )
}

function Playhead({ x, time }: { x: number; time: number }) {
  return <div className={styles.playhead} style={{ left: x }} data-testid="playhead" data-time={time.toFixed(3)} />
}

const segmentCache = new WeakMap<ScreenProject, Segment[]>()
function segmentsOf(doc: ScreenProject) {
  let segs = segmentCache.get(doc)
  if (!segs) segmentCache.set(doc, (segs = segments(doc)))
  return segs
}

function mergeCuts(cuts: Range[]) {
  return cuts.reduce<Range[]>((list, cut) => addCut(list, cut.start, cut.end), [])
}

/** The recording's sound and the microphone together, drawn for the visible part only; cut parts are dimmed. */
/** Every take's sound and microphone, with offsets on the project's time axis. */
function audioSourcesOf(doc: ScreenProject): Source[] {
  return placeClips(clipsOf(doc)).filter(isTake).flatMap((item) => placedSources(item).filter((source) => source.kind === "mic" || (source.kind === "screen" && source.hasAudio)))
}

function AudioLane({ doc, peaks, zoom, view }: { doc: ScreenProject; peaks: Record<string, Peaks>; zoom: number; view: { left: number; width: number } }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const sources = React.useMemo(() => audioSourcesOf(doc), [doc])
  React.useEffect(() => {
    const element = canvas.current
    if (!element) return
    const ratio = window.devicePixelRatio || 1
    const height = element.clientHeight
    element.width = Math.round(view.width * ratio)
    element.height = Math.round(height * ratio)
    const context = element.getContext("2d")
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, view.width, height)
    const style = getComputedStyle(element)
    const kept = mergeRanges([...doc.cuts, ...clipCuts(doc)])
    const mid = height / 2
    for (let x = 0; x < view.width; x++) {
      const from = (view.left + x) / zoom
      const to = (view.left + x + 1) / zoom
      let level = 0
      for (const source of sources) {
        const data = peaks[source.id]
        if (!data) continue
        const first = Math.max(0, Math.floor((from - source.offset) * data.perSecond))
        if (to <= source.offset || from >= source.offset + source.duration) continue
        const last = Math.min(data.min.length, Math.max(first + 1, Math.ceil((to - source.offset) * data.perSecond)))
        for (let index = first; index < last; index++) level = Math.max(level, -data.min[index], data.max[index])
      }
      if (!level) continue
      const cut = from < doc.trim.start || from > doc.trim.end || kept.some((range) => from >= range.start && from < range.end)
      context.fillStyle = style.color
      context.globalAlpha = cut ? 0.3 : 1
      const h = Math.max(1, Math.min(1, level * 1.6) * (height - 6))
      context.fillRect(x, mid - h / 2, 1, h)
    }
  }, [doc, peaks, sources, view, zoom])
  return (
    <div className={styles.lane}>
      <canvas ref={canvas} className="pointer-events-none absolute top-0 h-full text-[var(--sr-audio)]" style={{ left: view.left, width: view.width }} data-testid="waveform" data-ready={sources.every((source) => peaks[source.id]) ? "true" : "false"} aria-label="Sound waveform" role="img" />
    </div>
  )
}

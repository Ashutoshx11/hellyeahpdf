"use client"

import * as React from "react"
import { Music2, Plus } from "lucide-react"

import { ClipHandle, ClipLabel, Lane, Playhead, Ruler, TIMELINE_GUTTER, TimelineClip, timeToPx, type ClipTone } from "@/components/media-tools/timeline"
import { SCENE_KINDS, type LaunchProject, type Scene, type SceneKind, type TypographyProject } from "@/lib/motion/project"
import { TEXT_PRESETS } from "@/lib/motion/text-animations"
import { overlapInto, sceneStarts, totalDuration, MAX_SCENE, MIN_SCENE } from "@/lib/motion/timing"
import { cn } from "@/lib/utils"

import type { MotionPlayer } from "../lib/player"
import { usePlayerTime } from "./stage"
import { clock, softButton } from "./ui"

const TEXT_PRESET_LABEL = Object.fromEntries(TEXT_PRESETS.map((preset) => [preset.id, preset.label])) as Record<string, string>

const TONES: Record<SceneKind, ClipTone> = { title: "violet", feature: "sky", grid: "mint", quote: "amber", stat: "coral", outro: "violet" }

/** Pixels per second that fit `duration` into the lanes, never so tight that clips can't be grabbed. */
function useFitZoom(duration: number) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const zoom = Math.max(18, (width - TIMELINE_GUTTER * 2) / Math.max(1, duration))
  return { ref, zoom, width }
}

/** Ruler and playhead around the lanes; a press or drag on the ruler scrubs. */
function TimelineFrame({ duration, player, children, label }: { duration: number; player: MotionPlayer | null; children: (zoom: number) => React.ReactNode; label: string }) {
  const { ref, zoom } = useFitZoom(duration)
  const time = usePlayerTime(player)
  const ruler = React.useRef<HTMLDivElement>(null)
  const seekTo = (clientX: number) => {
    const rect = ruler.current?.getBoundingClientRect()
    if (!rect || !player) return
    player.pause()
    player.seek((clientX - rect.left) / zoom)
  }
  const contentWidth = TIMELINE_GUTTER * 2 + duration * zoom
  return (
    <div ref={ref} className="min-w-0 overflow-x-auto overscroll-x-contain" style={{ "--ruler": "34px", "--lane": "46px" } as React.CSSProperties}>
      <div className="relative" style={{ width: contentWidth, minWidth: "100%" }}>
        <div className="border-b border-border/70">
          <Ruler
            ref={ruler}
            zoom={zoom}
            from={0}
            to={duration}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={Number(duration.toFixed(2))}
            aria-valuenow={Number(time.toFixed(2))}
            aria-valuetext={clock(time)}
            className="border-b-0"
            style={{ marginLeft: TIMELINE_GUTTER, width: duration * zoom + TIMELINE_GUTTER }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              seekTo(event.clientX)
            }}
            onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seekTo(event.clientX) }}
            onKeyDown={(event) => {
              if (!player) return
              const step = event.shiftKey ? 1 : 0.1
              if (event.key === "ArrowLeft") { event.preventDefault(); player.seek(player.time - step) }
              if (event.key === "ArrowRight") { event.preventDefault(); player.seek(player.time + step) }
              if (event.key === "Home") { event.preventDefault(); player.seek(0) }
              if (event.key === "End") { event.preventDefault(); player.seek(duration) }
            }}
          />
        </div>
        <div className="relative space-y-0.5 pb-2">
          {children(zoom)}
        </div>
        <Playhead x={TIMELINE_GUTTER + timeToPx(time, zoom)} time={time} />
      </div>
    </div>
  )
}

/** Drags a clip edge: calls `onMove` with the seconds moved since the press. */
function useEdgeDrag(zoom: number, onMove: (seconds: number) => void) {
  return (event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    event.preventDefault()
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const move = (moveEvent: PointerEvent) => onMove((moveEvent.clientX - startX) / zoom)
    const up = () => {
      target.removeEventListener("pointermove", move)
      target.removeEventListener("pointerup", up)
      target.removeEventListener("pointercancel", up)
    }
    target.addEventListener("pointermove", move)
    target.addEventListener("pointerup", up)
    target.addEventListener("pointercancel", up)
  }
}

function sceneTitle(scene: Scene) {
  switch (scene.kind) {
    case "title": return scene.title
    case "feature": return scene.headline
    case "grid": return scene.headline
    case "quote": return scene.author ? `Quote · ${scene.author}` : "Quote"
    case "stat": return scene.value
    case "outro": return scene.title
  }
}

function SceneClip({ scene, index, start, end, zoom, selected, onSelect, onResize }: {
  scene: Scene
  index: number
  start: number
  end: number
  zoom: number
  selected: boolean
  onSelect: () => void
  onResize: (duration: number) => void
}) {
  const original = React.useRef(scene.duration)
  const drag = useEdgeDrag(zoom, (seconds) => onResize(Math.round(Math.min(MAX_SCENE, Math.max(MIN_SCENE, original.current + seconds)) * 10) / 10))
  const kind = SCENE_KINDS.find((item) => item.id === scene.kind)?.label ?? scene.kind
  return (
    <TimelineClip
      left={TIMELINE_GUTTER + timeToPx(start, zoom)}
      width={Math.max(8, (end - start) * zoom - 3)}
      tone={TONES[scene.kind]}
      selected={selected}
      role="button"
      tabIndex={0}
      aria-label={`Scene ${index + 1}: ${kind}, ${scene.duration.toFixed(1)} seconds`}
      data-scene-id={scene.id}
      data-testid="scene-clip"
      className="cursor-pointer"
      onPointerDown={(event) => { if (event.button === 0) onSelect() }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect() }
        if (event.altKey && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
          event.preventDefault()
          onResize(Math.round(Math.min(MAX_SCENE, Math.max(MIN_SCENE, scene.duration + (event.key === "ArrowRight" ? 0.5 : -0.5))) * 10) / 10)
        }
      }}
    >
      <span className="flex h-full min-w-0 flex-col justify-center">
        <ClipLabel>{kind}</ClipLabel>
        <span className="pointer-events-none block min-w-0 truncate px-2 text-[10px] leading-4 opacity-80">{sceneTitle(scene) || " "}</span>
      </span>
      <ClipHandle edge="end" onPointerDown={(event) => { original.current = scene.duration; drag(event) }} />
    </TimelineClip>
  )
}

/** Launch Video: the scenes end to end (each shown up to where the next takes over), transitions and the music. */
export function SceneTimeline({ doc, player, selected, onSelect, onResize, onAddScene, onAddMusic }: {
  doc: LaunchProject
  player: MotionPlayer | null
  selected: string | null
  onSelect: (id: string) => void
  onResize: (id: string, duration: number) => void
  onAddScene: (kind: SceneKind) => void
  onAddMusic: () => void
}) {
  const duration = totalDuration(doc.scenes, doc.transitionLength)
  const starts = sceneStarts(doc.scenes, doc.transitionLength)
  const [menu, setMenu] = React.useState(false)
  const menuRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false) }
    window.addEventListener("pointerdown", close)
    return () => window.removeEventListener("pointerdown", close)
  }, [menu])

  return (
    <div className="border-t border-border bg-card/30" data-testid="timeline">
      <div className="flex h-11 items-center gap-2 px-3">
        <h2 className="text-[12px] font-semibold text-foreground/85">Scenes</h2>
        <span className="text-[11px] text-muted-foreground tabular-nums">{doc.scenes.length} · {clock(duration)}</span>
        <div ref={menuRef} className="relative ml-auto">
          <button type="button" className={softButton} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)} data-testid="add-scene"><Plus className="size-3.5" aria-hidden="true" /> Add scene</button>
          {menu && (
            <div role="menu" aria-label="Scene types" className="absolute right-0 bottom-full z-40 mb-1 w-56 rounded-xl border border-border bg-popover p-1 shadow-xl">
              {SCENE_KINDS.map((kind) => (
                <button key={kind.id} type="button" role="menuitem" className="flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                  onClick={() => { setMenu(false); onAddScene(kind.id) }}>
                  <span className="text-[12px] font-medium">{kind.label}</span>
                  <span className="text-[11px] text-muted-foreground">{kind.hint}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <TimelineFrame duration={Math.max(1, duration)} player={player} label="Playhead">
        {(zoom) => (
          <>
            <Lane className="h-[var(--lane)]" aria-label="Scenes">
              {doc.scenes.map((scene, index) => {
                const next = index + 1 < doc.scenes.length ? starts[index + 1] + overlapInto(doc.scenes, index + 1, doc.transitionLength) / 2 : starts[index] + scene.duration
                const begin = index > 0 ? starts[index] + overlapInto(doc.scenes, index, doc.transitionLength) / 2 : 0
                return (
                  <SceneClip key={scene.id} scene={scene} index={index} start={begin} end={next} zoom={zoom} selected={selected === scene.id}
                    onSelect={() => { onSelect(scene.id); player?.pause(); player?.seek(starts[index] + Math.min(scene.duration * 0.6, 2.2)) }}
                    onResize={(value) => onResize(scene.id, value)} />
                )
              })}
              {doc.scenes.slice(1).map((scene, offset) => scene.transition !== "cut" && (
                <span key={`t-${scene.id}`} aria-hidden="true" title={`${scene.transition} transition`}
                  className="pointer-events-none absolute top-1/2 z-10 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-background bg-foreground/70"
                  style={{ left: TIMELINE_GUTTER + timeToPx(starts[offset + 1] + overlapInto(doc.scenes, offset + 1, doc.transitionLength) / 2, zoom) }} />
              ))}
            </Lane>
            <Lane className="h-9" aria-label="Music">
              {doc.music ? (
                <TimelineClip left={TIMELINE_GUTTER} width={Math.max(8, duration * zoom - 2)} tone="amber" className="top-1 bottom-1 cursor-default" aria-label={`Music: ${doc.music.name}`}>
                  <ClipLabel className="flex items-center gap-1.5 pt-1"><Music2 className="size-3" aria-hidden="true" /> {doc.music.name}</ClipLabel>
                </TimelineClip>
              ) : (
                <button type="button" onClick={onAddMusic} className={cn("absolute inset-y-1 flex items-center gap-1.5 rounded-lg border border-dashed border-foreground/20 px-3 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring")} style={{ left: TIMELINE_GUTTER, width: Math.max(120, Math.min(duration * zoom, 260)) }}>
                  <Music2 className="size-3" aria-hidden="true" /> Add music
                </button>
              )}
            </Lane>
          </>
        )}
      </TimelineFrame>
    </div>
  )
}

/** Animated Typography: one lane per line, from its start to when it leaves; drag a bar to move its start. */
export function LineTimeline({ doc, player, selected, onSelect, onMove }: {
  doc: TypographyProject
  player: MotionPlayer | null
  selected: string | null
  onSelect: (id: string) => void
  onMove: (id: string, start: number) => void
}) {
  const tones: ClipTone[] = ["violet", "sky", "mint", "amber", "coral"]
  return (
    <div className="border-t border-border bg-card/30" data-testid="timeline">
      <div className="flex h-11 items-center gap-2 px-3">
        <h2 className="text-[12px] font-semibold text-foreground/85">Lines</h2>
        <span className="text-[11px] text-muted-foreground tabular-nums">{doc.lines.length} · {clock(doc.duration)}</span>
      </div>
      <TimelineFrame duration={doc.duration} player={player} label="Playhead">
        {(zoom) => doc.lines.map((line, index) => (
          <Lane key={line.id} className="h-9" aria-label={`Line ${index + 1}`}>
            <LineClip line={line} index={index} zoom={zoom} tone={tones[index % tones.length]} total={doc.duration} selected={selected === line.id}
              onSelect={() => onSelect(line.id)} onMove={(start) => onMove(line.id, start)} />
          </Lane>
        ))}
      </TimelineFrame>
    </div>
  )
}

function LineClip({ line, index, zoom, tone, total, selected, onSelect, onMove }: {
  line: TypographyProject["lines"][number]
  index: number
  zoom: number
  tone: ClipTone
  total: number
  selected: boolean
  onSelect: () => void
  onMove: (start: number) => void
}) {
  const original = React.useRef(line.start)
  const end = line.end ?? total
  const drag = useEdgeDrag(zoom, (seconds) => onMove(Math.round(Math.min(total - 0.5, Math.max(0, original.current + seconds)) * 10) / 10))
  return (
    <TimelineClip left={TIMELINE_GUTTER + timeToPx(line.start, zoom)} width={Math.max(10, (end - line.start) * zoom - 2)} tone={tone} selected={selected} className="top-1 bottom-1"
      role="button" tabIndex={0} aria-label={`Line ${index + 1}: ${line.text}, starts at ${line.start.toFixed(1)} s`} data-testid="line-clip"
      onPointerDown={(event) => { if (event.button !== 0) return; onSelect(); original.current = line.start; drag(event) }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); onMove(Math.round(Math.min(total - 0.5, Math.max(0, line.start + (event.key === "ArrowRight" ? 0.1 : -0.1))) * 10) / 10) }
        if (event.key === "Enter") onSelect()
      }}>
      <ClipLabel className="pt-1">{line.text || " "} <span className="font-normal opacity-75">· {TEXT_PRESET_LABEL[line.animation.preset]}</span></ClipLabel>
    </TimelineClip>
  )
}

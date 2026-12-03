"use client"

import * as React from "react"
import { ChevronRight, Diamond, LocateFixed, MoveLeft, MoveRight, Trash2, ZoomIn, ZoomOut } from "lucide-react"

import { SPEED_PRESETS } from "@/lib/media/model/video-edit"
import { cn } from "@/lib/utils"

import { EASINGS, MAX_ZOOM_DEPTH, MAX_ZOOM_EASE, MIN_ZOOM_DEPTH } from "@/lib/media/model/motion"

import {
  addMotionKey, adjacentBefore, applyKenBurns, FPS_CHOICES, MAX_FADE, maxTransition, removeMotionKey, removeZoom, setMotion, SIZE_PRESETS, TRANSITION_KINDS,
  updateClip, updateMotionKey, updateProject, updateZoom, zoomLimits,
  type Clip, type ClipChange, type Easing, type KenBurns, type MediaClip, type Track, type VideoProject, type ZoomChange, type ZoomRegion,
} from "../model/document"
import type { VideoEditor } from "../hooks/use-video-editor"
import type { PreviewPlayer } from "../lib/preview-player"
import { clipLabel, EASING_NAMES, TRANSITION_NAMES, usePlayhead, zoomLabel } from "./timeline"

const field = "h-11 @4xl:h-8 w-full min-w-0 rounded-lg border border-border bg-background/50 px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
const label = "text-[10px] font-medium tracking-[0.06em] text-muted-foreground uppercase"

/** A number field that edits as you type (merged into one undo step) and shows the stored value once you leave it. */
function NumberInput({ name, value, min, max, step = 1, suffix, scale = 1, onChange, disabled }: {
  name: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  /** Shown value = stored × scale (percent fields). */
  scale?: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  const shown = Math.round(value * scale * 1000) / 1000
  const [text, setText] = React.useState(String(shown))
  const [focused, setFocused] = React.useState(false)
  // While typing, the field keeps what was typed; otherwise it follows the stored value.
  const display = focused ? text : String(shown)
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={label}>{name}{suffix ? <span className="normal-case"> ({suffix})</span> : null}</span>
      <input
        type="number"
        inputMode="decimal"
        className={field}
        value={display}
        min={min * scale}
        max={max * scale}
        step={step}
        disabled={disabled}
        aria-label={name}
        onFocus={() => { setText(String(shown)); setFocused(true) }}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          setText(event.target.value)
          const parsed = Number.parseFloat(event.target.value)
          if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed / scale)))
        }}
      />
    </label>
  )
}

function Range({ name, value, min, max, step, format, onChange, disabled }: { name: string; value: number; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void; disabled?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={cn(label, "flex justify-between")}><span>{name}</span><span className="tabular-nums normal-case">{format(value)}</span></span>
      <input type="range" className="w-full accent-primary" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={name} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-border px-3 py-3 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="text-[11px] font-semibold" aria-hidden="true">{title}</p>
      {children}
    </fieldset>
  )
}

/** A row of choices as toggle buttons. */
function Segmented<T extends string>({ name, value, options, onChange, disabled }: { name: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className={cn(label, "mb-1")}>{name}</legend>
      <div className="grid grid-cols-4 gap-0.5 rounded-lg border border-border bg-background/50 p-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className="h-10 min-w-0 truncate rounded-md px-1 text-[11px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-sm @4xl:h-7"
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

const EASING_OPTIONS = EASINGS.map((easing) => ({ value: easing, label: EASING_NAMES[easing] }))

/** Settings of the selected clip or zoom region, or of the project when nothing is selected. */
export function Inspector({ editor, doc, player }: { editor: VideoEditor; doc: VideoProject; player: PreviewPlayer | null }) {
  const selected = editor.selected
  if (editor.selectedZoom) return <ZoomSettings key={editor.selectedZoom.id} editor={editor} region={editor.selectedZoom} doc={doc} />
  if (!selected) return <ProjectSettings editor={editor} doc={doc} />
  return <ClipSettings key={selected.clip.id} editor={editor} doc={doc} clip={selected.clip} track={selected.track} index={selected.index} player={player} />
}

function ZoomSettings({ editor, doc, region }: { editor: VideoEditor; doc: VideoProject; region: ZoomRegion }) {
  const set = (change: ZoomChange, key?: string) => editor.commit((current) => updateZoom(current, region.id, change), key ? `${region.id}:${key}` : undefined)
  const limits = zoomLimits(doc, region.id)
  const longest = limits ? limits.latestEnd - region.start : region.duration
  return (
    <div role="region" aria-label="Zoom settings" data-zoom-settings={region.id}>
      <Group title="Zoom">
        <p className="text-[11px] text-muted-foreground">{zoomLabel(region)} · {region.start.toFixed(2)}–{(region.start + region.duration).toFixed(2)} s</p>
        <Range name="Depth" value={region.depth} min={MIN_ZOOM_DEPTH} max={MAX_ZOOM_DEPTH} step={0.1} format={(value) => `${value.toFixed(1)}×`} onChange={(value) => set({ depth: value }, "depth")} />
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Start" suffix="s" value={region.start} min={0} max={48 * 3600} step={0.1} disabled onChange={() => undefined} />
          <NumberInput name="Duration" suffix="s" value={region.duration} min={0.2} max={longest} step={0.1} onChange={(value) => set({ duration: value }, "duration")} />
        </div>
      </Group>
      <Group title="Target">
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Target X" suffix="%" value={region.focus.x} scale={100} min={0} max={1} onChange={(value) => set({ focus: { x: value } }, "focus-x")} />
          <NumberInput name="Target Y" suffix="%" value={region.focus.y} scale={100} min={0} max={1} onChange={(value) => set({ focus: { y: value } }, "focus-y")} />
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">Click or drag on the preview to aim. Zooms that end within a second of the next one pan straight across to it.</p>
      </Group>
      <Group title="Motion">
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Ease in" suffix="s" value={region.easeIn} min={0} max={Math.min(MAX_ZOOM_EASE, region.duration)} step={0.1} onChange={(value) => set({ easeIn: value }, "ease-in")} />
          <NumberInput name="Ease out" suffix="s" value={region.easeOut} min={0} max={Math.min(MAX_ZOOM_EASE, region.duration)} step={0.1} onChange={(value) => set({ easeOut: value }, "ease-out")} />
        </div>
        <Segmented name="Easing" value={region.easing} options={EASING_OPTIONS} onChange={(value) => set({ easing: value })} />
      </Group>
      <Group title="Region">
        <button type="button" className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border text-[11px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" onClick={() => { editor.commit(removeZoom(doc, region.id)); editor.select(null) }}>
          <Trash2 className="size-3.5" aria-hidden="true" /> Remove zoom
        </button>
      </Group>
    </div>
  )
}

const KEN_BURNS: { preset: KenBurns; label: string; icon: typeof ZoomIn }[] = [
  { preset: "zoom-in", label: "Zoom in", icon: ZoomIn },
  { preset: "zoom-out", label: "Zoom out", icon: ZoomOut },
  { preset: "pan-left", label: "Pan left", icon: MoveLeft },
  { preset: "pan-right", label: "Pan right", icon: MoveRight },
]

const iconButton = "flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40 @4xl:size-7"
const formatPx = (value: number) => String(Math.round(value * 10) / 10)
/** 0 s, 1.5 s, 2.95 s: as few decimals as the time needs (keys are kept to the hundredth). */
const formatSeconds = (value: number) => `${Math.round(value * 100) / 100}s`

/**
 * One keyframe: a single line (time, scale and x, y) that opens to edit its four values and easing, with buttons to
 * move the playhead to it and to remove it.
 */
function KeyRow({ clip, index, locked, open, current, onToggle, onMoved, onJump, onRemove, edit }: {
  clip: MediaClip
  index: number
  locked: boolean
  open: boolean
  current: boolean
  onToggle: () => void
  /** Keys stay in time order, so a new time can move this one; it stays open where it lands. */
  onMoved: (index: number) => void
  onJump: () => void
  onRemove: () => void
  edit: (change: (doc: VideoProject) => VideoProject, key?: string) => void
}) {
  const key = clip.motion[index]
  const name = `Key ${index + 1}`
  const panel = React.useId()
  return (
    <li className={cn("border-b border-border/60 last:border-b-0", current && "bg-primary/[0.06]")} data-keyframe-row={index} data-open={open || undefined} data-current={current || undefined}>
      <div className="flex items-center gap-0.5 pr-0.5">
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left text-[11px] outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @4xl:min-h-7"
          aria-expanded={open} aria-controls={panel} aria-label={`${name}: ${key.time.toFixed(2)} s, ${Math.round(key.scale * 100)}%, x ${formatPx(key.x)}, y ${formatPx(key.y)}`} onClick={onToggle}>
          <ChevronRight className={cn("size-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden="true" />
          <Diamond className={cn("size-3 shrink-0", current ? "fill-current text-primary" : "text-muted-foreground")} aria-hidden="true" />
          <span className="shrink-0 font-medium">{index + 1}</span>
          <span className="flex min-w-0 gap-2 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground tabular-nums" aria-hidden="true">
            <span className="text-foreground/80">{formatSeconds(key.time)}</span>
            <span>{Math.round(key.scale * 100)}%</span>
            <span className="truncate">{Math.round(key.x)}, {Math.round(key.y)}</span>
          </span>
        </button>
        <button type="button" className={iconButton} aria-label={`Jump to key ${index + 1}`} title="Move the playhead to this key" onClick={onJump}>
          <LocateFixed className="size-3.5" aria-hidden="true" />
        </button>
        <button type="button" className={iconButton} disabled={locked} aria-label={`Remove key ${index + 1}`} title="Remove this key" onClick={onRemove}>
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div id={panel} className="space-y-1.5 px-2 pt-0.5 pb-2">
          <div className="grid grid-cols-2 gap-1.5">
            <NumberInput name={`${name} time`} suffix="s" value={key.time} min={0} max={clip.duration} step={0.1} disabled={locked} onChange={(value) => {
              edit((doc) => updateMotionKey(doc, clip.id, index, { time: value }), `${index}-time`)
              onMoved(clip.motion.filter((other, at) => at !== index && other.time < value).length)
            }} />
            <NumberInput name={`${name} scale`} suffix="%" value={key.scale} scale={100} min={0.05} max={10} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { scale: value }), `${index}-scale`)} />
            <NumberInput name={`${name} X`} suffix="px" value={key.x} min={-8192} max={8192} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { x: value }), `${index}-x`)} />
            <NumberInput name={`${name} Y`} suffix="px" value={key.y} min={-8192} max={8192} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { y: value }), `${index}-y`)} />
          </div>
          {index > 0 && (
            <label className="flex flex-col gap-1">
              <span className={label}>Easing into it</span>
              <select className={field} value={key.easing} disabled={locked} aria-label={`${name} easing`} onChange={(event) => edit((doc) => updateMotionKey(doc, clip.id, index, { easing: event.target.value as Easing }))}>
                {EASINGS.map((easing) => <option key={easing} value={easing}>{EASING_NAMES[easing]}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </li>
  )
}

/** A clip's keyframed move: Ken Burns presets that write keyframes, and the keyframes themselves to edit. */
function MotionSettings({ editor, clip, locked, player }: { editor: VideoEditor; clip: MediaClip; locked: boolean; player: PreviewPlayer | null }) {
  const edit = (change: (doc: VideoProject) => VideoProject, key?: string) => editor.commit(change, key ? `${clip.id}:motion-${key}` : undefined)
  const local = usePlayhead(player) - clip.start
  const atPlayhead = local >= 0 && local <= clip.duration
  // One key open for editing at a time; the rest stay one line each.
  const [open, setOpen] = React.useState<number | null>(null)
  const small = "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-[11px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 @4xl:h-8"
  return (
    <Group title="Motion">
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Ken Burns presets">
        {KEN_BURNS.map(({ preset, label: name, icon: Icon }) => (
          <button key={preset} type="button" className={small} disabled={locked} onClick={() => edit((doc) => applyKenBurns(doc, clip.id, preset))} title={`Slow ${name.toLowerCase()} over the whole clip (as keyframes)`}>
            <Icon className="size-3.5 shrink-0" aria-hidden="true" /> {name}
          </button>
        ))}
      </div>
      {clip.motion.length > 0 && (
        <ol className="overflow-hidden rounded-lg border border-border/70 bg-background/30" aria-label="Keyframes">
          {clip.motion.map((key, index) => (
            <KeyRow key={index} clip={clip} index={index} locked={locked} open={open === index} current={atPlayhead && Math.abs(local - key.time) < 0.02}
              onToggle={() => setOpen(open === index ? null : index)} onMoved={setOpen}
              onJump={() => { player?.pause(); player?.seek(clip.start + key.time) }}
              onRemove={() => { setOpen(null); edit((doc) => removeMotionKey(doc, clip.id, index)) }}
              edit={edit} />
          ))}
        </ol>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className={small} disabled={locked || !atPlayhead} onClick={() => { edit((doc) => addMotionKey(doc, clip.id, local)); setOpen(clip.motion.filter((key) => key.time < local - 1e-3).length) }} title={atPlayhead ? "Add a keyframe at the playhead" : "Move the playhead over this clip to add a keyframe"}>
          <Diamond className="size-3.5" aria-hidden="true" /> Key at playhead
        </button>
        <button type="button" className={small} disabled={locked || !clip.motion.length} onClick={() => edit((doc) => setMotion(doc, clip.id, []))}>Clear motion</button>
      </div>
      <p className="text-[10px] leading-4 text-muted-foreground">Keyframes add to the position and multiply the scale. Times are from the clip’s start.</p>
    </Group>
  )
}

function ProjectSettings({ editor, doc }: { editor: VideoEditor; doc: VideoProject }) {
  const set = (change: Parameters<typeof updateProject>[1], key?: string) => editor.commit((current) => updateProject(current, change), key)
  return (
    <div aria-label="Project settings" role="region">
      <Group title="Project">
        <label className="flex flex-col gap-1">
          <span className={label}>Name</span>
          <input className={field} value={doc.name} maxLength={120} onChange={(event) => set({ name: event.target.value }, "project-name")} aria-label="Project name" />
        </label>
        <fieldset>
          <legend className={label}>Frame size</legend>
          <div className="mt-1 grid grid-cols-2 gap-1">
            {SIZE_PRESETS.map((preset) => {
              const active = doc.width === preset.width && doc.height === preset.height
              return (
                <button key={preset.id} type="button" aria-pressed={active} onClick={() => set({ width: preset.width, height: preset.height })} className={cn("min-h-11 rounded-lg border px-2 py-1.5 text-left @4xl:min-h-0 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? "border-primary/40 bg-primary/10" : "border-border hover:bg-accent")}>
                  <span className="block font-medium">{preset.label}</span>
                  <span className="block text-[10px] text-muted-foreground">{preset.detail}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className={label}>Background</span>
            <input type="color" className="h-11 w-full @4xl:h-8 rounded-lg border border-border bg-background/50" value={doc.background} onChange={(event) => set({ background: event.target.value }, "background")} aria-label="Background colour" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Frame rate</span>
            <select className={field} value={doc.fps} onChange={(event) => set({ fps: Number(event.target.value) })} aria-label="Frame rate">
              {FPS_CHOICES.map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}
            </select>
          </label>
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground" data-testid="project-summary">{doc.width} × {doc.height} at {doc.fps} fps. Select a clip to change it.</p>
      </Group>
    </div>
  )
}

function ClipSettings({ editor, doc, clip, track, index, player }: { editor: VideoEditor; doc: VideoProject; clip: Clip; track: Track; index: number; player: PreviewPlayer | null }) {
  const locked = track.locked
  const set = (change: ClipChange, key?: string) => editor.commit((current) => updateClip(current, clip.id, change), key ? `${clip.id}:${key}` : undefined)
  const before = adjacentBefore(track, index)
  const media = clip.kind === "video" || clip.kind === "audio"
  const visual = clip.kind !== "audio"
  return (
    <div role="region" aria-label="Clip settings" data-clip-settings={clip.id}>
      <Group title={clip.kind === "text" ? "Title" : clip.kind === "image" ? "Image" : clip.kind === "audio" ? "Sound" : "Video"}>
        <p className="truncate text-[11px] text-muted-foreground" title={clipLabel(doc, clip)}>{clipLabel(doc, clip)} · {track.name}{locked ? " · locked" : ""}</p>
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Start" suffix="s" value={clip.start} min={0} max={48 * 3600} step={0.1} disabled onChange={() => undefined} />
          <NumberInput name="Duration" suffix="s" value={clip.duration} min={0.1} max={3600} step={0.1} disabled={locked || media} onChange={(value) => set({ duration: value }, "duration")} />
        </div>
        {media && <p className="text-[10px] leading-4 text-muted-foreground">Drag the clip’s edges on the timeline to trim it.</p>}
      </Group>

      {clip.kind === "text" && (
        <Group title="Text">
          <label className="flex flex-col gap-1">
            <span className={label}>Text</span>
            <textarea className={cn(field, "h-16 resize-none py-1.5 @4xl:h-16")} value={clip.text} maxLength={500} disabled={locked} onChange={(event) => set({ text: event.target.value }, "text")} aria-label="Text" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className={label}>Font</span>
              <select className={field} value={clip.font} disabled={locked} onChange={(event) => set({ font: event.target.value as "sans" })} aria-label="Font">
                <option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option>
              </select>
            </label>
            <NumberInput name="Text size" suffix="px" value={clip.size} min={8} max={600} disabled={locked} onChange={(value) => set({ size: value }, "size")} />
          </div>
          <div className="grid grid-cols-3 items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className={label}>Colour</span>
              <input type="color" className="h-11 w-full @4xl:h-8 rounded-lg border border-border" value={clip.color} disabled={locked} onChange={(event) => set({ color: event.target.value }, "color")} aria-label="Text colour" />
            </label>
            <label className="flex h-11 items-center gap-1.5 text-[11px] @4xl:h-8"><input type="checkbox" checked={clip.bold} disabled={locked} onChange={(event) => set({ bold: event.target.checked })} /> Bold</label>
            <label className="flex h-11 items-center gap-1.5 text-[11px] @4xl:h-8"><input type="checkbox" checked={clip.box !== null} disabled={locked} onChange={(event) => set({ box: event.target.checked ? "#000000" : null })} aria-label="Background box" /> Box</label>
          </div>
          {clip.box !== null && (
            <div className="grid grid-cols-2 items-end gap-2">
              <label className="flex flex-col gap-1">
                <span className={label}>Box colour</span>
                <input type="color" className="h-11 w-full @4xl:h-8 rounded-lg border border-border" value={clip.box} disabled={locked} onChange={(event) => set({ box: event.target.value }, "box")} aria-label="Box colour" />
              </label>
              <Range name="Box opacity" value={clip.boxOpacity} min={0} max={1} step={0.05} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ boxOpacity: value }, "box-opacity")} />
            </div>
          )}
        </Group>
      )}

      {visual && (
        <Group title="Position">
          <div className="grid grid-cols-2 gap-2">
            <NumberInput name="X" suffix="px" value={clip.transform.x} min={-8192} max={8192} disabled={locked} onChange={(value) => set({ transform: { x: value } }, "x")} />
            <NumberInput name="Y" suffix="px" value={clip.transform.y} min={-8192} max={8192} disabled={locked} onChange={(value) => set({ transform: { y: value } }, "y")} />
            <NumberInput name="Scale" suffix="%" value={clip.transform.scale} scale={100} min={0.05} max={10} disabled={locked} onChange={(value) => set({ transform: { scale: value } }, "scale")} />
            <NumberInput name="Rotation" suffix="°" value={clip.transform.rotation} min={-360} max={360} disabled={locked} onChange={(value) => set({ transform: { rotation: value } }, "rotation")} />
          </div>
          <Range name="Opacity" value={clip.transform.opacity} min={0} max={1} step={0.01} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ transform: { opacity: value } }, "opacity")} />
          <button type="button" className="h-11 rounded text-[10px] text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 @4xl:h-auto" disabled={locked} onClick={() => set({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } })}>Reset position</button>
        </Group>
      )}

      {(clip.kind === "video" || clip.kind === "image") && <MotionSettings editor={editor} clip={clip} locked={locked} player={player} />}

      {visual && clip.kind !== "text" && (
        <Group title="Crop">
          <div className="grid grid-cols-2 gap-2">
            {(["left", "right", "top", "bottom"] as const).map((side) => (
              <NumberInput key={side} name={`Crop ${side}`} suffix="%" value={clip.crop[side]} scale={100} min={0} max={0.9} disabled={locked} onChange={(value) => set({ crop: { [side]: value } }, `crop-${side}`)} />
            ))}
          </div>
        </Group>
      )}

      {(media || clip.kind === "video") && (
        <Group title="Speed and sound">
          {media && (
            <label className="flex flex-col gap-1">
              <span className={label}>Speed</span>
              <select className={field} value={String(clip.speed)} disabled={locked} onChange={(event) => set({ speed: Number(event.target.value) })} aria-label="Speed">
                {[...new Set([1, ...SPEED_PRESETS, clip.speed])].sort((a, b) => a - b).map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
              </select>
            </label>
          )}
          {(clip.kind === "audio" || doc.assets[clip.assetId]?.hasAudio) ? (
            <Range name="Volume" value={clip.volume} min={0} max={2} step={0.05} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ volume: value }, "volume")} />
          ) : <p className="text-[10px] text-muted-foreground">This video has no sound.</p>}
        </Group>
      )}

      <Group title="Fades">
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Fade in" suffix="s" value={clip.fadeIn} min={0} max={Math.min(MAX_FADE, clip.duration)} step={0.1} disabled={locked} onChange={(value) => set({ fadeIn: value }, "fade-in")} />
          <NumberInput name="Fade out" suffix="s" value={clip.fadeOut} min={0} max={Math.min(MAX_FADE, clip.duration)} step={0.1} disabled={locked} onChange={(value) => set({ fadeOut: value }, "fade-out")} />
        </div>
        <p className="text-[10px] leading-4 text-muted-foreground">{clip.kind === "audio" ? "Fades the sound in and out." : "Fades the picture (and its sound) in from and out to what’s underneath."}</p>
      </Group>

      <Group title="Transition in">
        {before ? (
          <>
            <label className="flex flex-col gap-1">
              <span className={label}>From “{clipLabel(doc, before)}”</span>
              <select
                className={field}
                aria-label="Transition"
                value={clip.transition?.kind ?? "none"}
                disabled={locked}
                onChange={(event) => set({ transition: event.target.value === "none" ? null : { kind: event.target.value as "crossfade", duration: clip.transition?.duration ?? Math.min(1, maxTransition(before, clip)) } })}
              >
                <option value="none">None (cut)</option>
                {TRANSITION_KINDS.map((kind) => <option key={kind} value={kind}>{TRANSITION_NAMES[kind]}</option>)}
              </select>
            </label>
            {clip.transition && <NumberInput name="Transition length" suffix="s" value={clip.transition.duration} min={0.1} max={maxTransition(before, clip)} step={0.1} disabled={locked} onChange={(value) => set({ transition: { kind: clip.transition!.kind, duration: value } }, "transition")} />}
          </>
        ) : (
          <p className="text-[10px] leading-4 text-muted-foreground">Put this clip right after another on the same track (snap it to the end) to add a crossfade, a dip to black or a zoom through.</p>
        )}
      </Group>
    </div>
  )
}

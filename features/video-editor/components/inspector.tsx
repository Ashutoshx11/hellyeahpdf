"use client"

import * as React from "react"
import { ChevronRight, Diamond, LocateFixed, MoveLeft, MoveRight, RotateCcw, Trash2, ZoomIn, ZoomOut } from "lucide-react"

import { SPEED_PRESETS } from "@/lib/media/model/video-edit"
import { cn } from "@/lib/utils"
import { WallpaperPicker } from "@/components/graphics/wallpaper-picker"
import { DEFAULT_WALLPAPER } from "@/lib/graphics/wallpapers"

import { EASINGS, MAX_ZOOM_DEPTH, MAX_ZOOM_EASE, MIN_ZOOM_DEPTH } from "@/lib/media/model/motion"

import {
  addMotionKey, adjacentBefore, applyKenBurns, detachAudio, FPS_CHOICES, MAX_FADE, maxTransition, removeMotionKey, removeZoom, setMotion, SIZE_PRESETS, TRANSITION_KINDS,
  updateClip, updateMotionKey, updateProject, updateZoom, zoomLimits,
  type Clip, type ClipChange, type Easing, type KenBurns, type MediaClip, type Track, type VideoProject, type ZoomChange, type ZoomRegion,
} from "../model/document"
import type { VideoEditor } from "../hooks/use-video-editor"
import type { PreviewPlayer } from "../lib/preview-player"
import { clipLabel, EASING_NAMES, TRANSITION_NAMES, usePlayhead, zoomLabel } from "./timeline"
import { Choice, ColorField, Field, field, Hint, iconButton, More, NumberInput, Range, Section, softButton, SwitchRow } from "./ui"

const EASING_OPTIONS = EASINGS.map((easing) => ({ value: easing, label: EASING_NAMES[easing] }))

/** One line under a section title: what's selected and where. */
function Meta({ children, title }: { children: React.ReactNode; title?: string }) {
  return <p className="-mt-1 truncate text-[11px] text-muted-foreground tabular-nums" title={title}>{children}</p>
}

/** A small text button on the right of a section title. */
function TitleAction({ label, title, onClick, disabled, children }: { label: string; title?: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" className="-my-3 -mr-2 flex h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:-my-1 @4xl:h-7"
      aria-label={label} title={title ?? label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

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
      <Section title="Zoom" action={
        <TitleAction label="Remove zoom" title="Remove this zoom region (Delete)" onClick={() => { editor.commit(removeZoom(doc, region.id)); editor.select(null) }}>
          <Trash2 className="size-3.5" aria-hidden="true" /> Remove
        </TitleAction>
      }>
        <Meta>{zoomLabel(region)} · {region.start.toFixed(2)}–{(region.start + region.duration).toFixed(2)} s</Meta>
        <Range name="Depth" value={region.depth} min={MIN_ZOOM_DEPTH} max={MAX_ZOOM_DEPTH} step={0.1} format={(value) => `${value.toFixed(1)}×`} onChange={(value) => set({ depth: value }, "depth")} />
        <NumberInput name="Duration" suffix="s" value={region.duration} min={0.2} max={longest} step={0.1} onChange={(value) => set({ duration: value }, "duration")} />
      </Section>
      <Section title="Target">
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Target X" label="X" suffix="%" value={region.focus.x} scale={100} min={0} max={1} onChange={(value) => set({ focus: { x: value } }, "focus-x")} />
          <NumberInput name="Target Y" label="Y" suffix="%" value={region.focus.y} scale={100} min={0} max={1} onChange={(value) => set({ focus: { y: value } }, "focus-y")} />
        </div>
        <Hint>Click or drag on the preview to aim. A zoom that ends within a second of the next pans straight to it.</Hint>
      </Section>
      <Section title="Motion">
        <Choice label="Easing" value={region.easing} options={EASING_OPTIONS} onChange={(value) => set({ easing: value })} />
        <More id="zoom-ease" label="Ease times">
          <div className="grid grid-cols-2 gap-2">
            <NumberInput name="Ease in" suffix="s" value={region.easeIn} min={0} max={Math.min(MAX_ZOOM_EASE, region.duration)} step={0.1} onChange={(value) => set({ easeIn: value }, "ease-in")} />
            <NumberInput name="Ease out" suffix="s" value={region.easeOut} min={0} max={Math.min(MAX_ZOOM_EASE, region.duration)} step={0.1} onChange={(value) => set({ easeOut: value }, "ease-out")} />
          </div>
        </More>
      </Section>
    </div>
  )
}

const KEN_BURNS: { preset: KenBurns; label: string; icon: typeof ZoomIn }[] = [
  { preset: "zoom-in", label: "Zoom in", icon: ZoomIn },
  { preset: "zoom-out", label: "Zoom out", icon: ZoomOut },
  { preset: "pan-left", label: "Pan left", icon: MoveLeft },
  { preset: "pan-right", label: "Pan right", icon: MoveRight },
]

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
  const moves = clip.kind !== "audio"
  const percent = (value: number | undefined) => `${Math.round((value ?? 1) * 100)}%`
  const panel = React.useId()
  return (
    <li className={cn("rounded-lg", current && "bg-foreground/[0.05]")} data-keyframe-row={index} data-open={open || undefined} data-current={current || undefined}>
      <div className="flex items-center">
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left text-[12px] outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-8"
          aria-expanded={open} aria-controls={panel} aria-label={moves ? `${name}: ${key.time.toFixed(2)} s, ${Math.round(key.scale * 100)}%, x ${formatPx(key.x)}, y ${formatPx(key.y)}, opacity ${percent(key.opacity)}${clip.kind === "video" ? `, volume ${percent(key.volume)}` : ""}` : `${name}: ${key.time.toFixed(2)} s, volume ${percent(key.volume)}`} onClick={onToggle}>
          <ChevronRight className={cn("size-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden="true" />
          <Diamond className={cn("size-3 shrink-0", current ? "fill-current text-foreground" : "text-muted-foreground")} aria-hidden="true" />
          <span className="flex min-w-0 gap-2 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground tabular-nums" aria-hidden="true">
            <span className="font-medium text-foreground">{formatSeconds(key.time)}</span>
            {moves && <span>{Math.round(key.scale * 100)}%</span>}
            {moves && <span className="truncate">{Math.round(key.x)}, {Math.round(key.y)}</span>}
            {(key.opacity !== undefined && moves) && <span>◐ {percent(key.opacity)}</span>}
            {(key.volume !== undefined && clip.kind !== "image") && <span>♪ {percent(key.volume)}</span>}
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
        <div id={panel} className="space-y-2 px-1.5 pt-1 pb-3">
          <div className="grid grid-cols-2 gap-2">
            <NumberInput name={`${name} time`} label="Time" suffix="s" value={key.time} min={0} max={clip.duration} step={0.1} disabled={locked} onChange={(value) => {
              edit((doc) => updateMotionKey(doc, clip.id, index, { time: value }), `${index}-time`)
              onMoved(clip.motion.filter((other, at) => at !== index && other.time < value).length)
            }} />
            {moves && <NumberInput name={`${name} scale`} label="Scale" suffix="%" value={key.scale} scale={100} min={0.05} max={10} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { scale: value }), `${index}-scale`)} />}
            {moves && <NumberInput name={`${name} X`} label="X" suffix="px" value={key.x} min={-8192} max={8192} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { x: value }), `${index}-x`)} />}
            {moves && <NumberInput name={`${name} Y`} label="Y" suffix="px" value={key.y} min={-8192} max={8192} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { y: value }), `${index}-y`)} />}
            {moves && <NumberInput name={`${name} opacity`} label="Opacity" suffix="%" value={key.opacity ?? 1} scale={100} min={0} max={1} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { opacity: value }), `${index}-opacity`)} />}
            {clip.kind !== "image" && <NumberInput name={`${name} volume`} label="Volume" suffix="%" value={key.volume ?? 1} scale={100} min={0} max={1} disabled={locked} onChange={(value) => edit((doc) => updateMotionKey(doc, clip.id, index, { volume: value }), `${index}-volume`)} />}
          </div>
          {index > 0 && (
            <Field label="Easing into it">
              <select className={field} value={key.easing} disabled={locked} aria-label={`${name} easing`} onChange={(event) => edit((doc) => updateMotionKey(doc, clip.id, index, { easing: event.target.value as Easing }))}>
                {EASINGS.map((easing) => <option key={easing} value={easing}>{EASING_NAMES[easing]}</option>)}
              </select>
            </Field>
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
  return (
    <Section title={clip.kind === "audio" ? "Volume keys" : "Motion"} action={clip.motion.length > 0 ? (
      <TitleAction label="Clear motion" title="Remove every keyframe" disabled={locked} onClick={() => { setOpen(null); edit((doc) => setMotion(doc, clip.id, [])) }}>Clear</TitleAction>
    ) : undefined}>
      {clip.kind !== "audio" && <div className="grid grid-cols-2 gap-1" role="group" aria-label="Ken Burns presets">
        {KEN_BURNS.map(({ preset, label: name, icon: Icon }) => (
          <button key={preset} type="button" className={softButton} disabled={locked} onClick={() => edit((doc) => applyKenBurns(doc, clip.id, preset))} title={`Slow ${name.toLowerCase()} over the whole clip (as keyframes)`}>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /> {name}
          </button>
        ))}
      </div>}
      {clip.motion.length > 0 && (
        <ol className="-mx-1.5 space-y-0.5" aria-label="Keyframes">
          {clip.motion.map((key, index) => (
            <KeyRow key={index} clip={clip} index={index} locked={locked} open={open === index} current={atPlayhead && Math.abs(local - key.time) < 0.02}
              onToggle={() => setOpen(open === index ? null : index)} onMoved={setOpen}
              onJump={() => { player?.pause(); player?.seek(clip.start + key.time) }}
              onRemove={() => { setOpen(null); edit((doc) => removeMotionKey(doc, clip.id, index)) }}
              edit={edit} />
          ))}
        </ol>
      )}
      <button type="button" className={cn(softButton, "w-full")} disabled={locked || !atPlayhead} onClick={() => { edit((doc) => addMotionKey(doc, clip.id, local)); setOpen(clip.motion.filter((key) => key.time < local - 1e-3).length) }} title={atPlayhead ? "Add a keyframe at the playhead" : "Move the playhead over this clip to add a keyframe"}>
        <Diamond className="size-3.5 text-muted-foreground" aria-hidden="true" /> Key at playhead
      </button>
      <Hint>{clip.kind === "audio" ? "Volume keys multiply the clip’s volume." : "Keyframes add to the position and multiply the scale, opacity and volume."} Times are from the clip’s start.</Hint>
    </Section>
  )
}

function ProjectSettings({ editor, doc }: { editor: VideoEditor; doc: VideoProject }) {
  const set = (change: Parameters<typeof updateProject>[1], key?: string) => editor.commit((current) => updateProject(current, change), key)
  const size = SIZE_PRESETS.find((preset) => doc.width === preset.width && doc.height === preset.height)
  return (
    <div aria-label="Project settings" role="region">
      <Section title="Project">
        <Field label="Name">
          <input className={field} value={doc.name} maxLength={120} onChange={(event) => set({ name: event.target.value }, "project-name")} aria-label="Project name" />
        </Field>
        <Choice label="Frame size" value={size?.id ?? null} columns={4}
          options={SIZE_PRESETS.map((preset) => ({ value: preset.id, label: preset.label, title: preset.detail }))}
          onChange={(id) => { const preset = SIZE_PRESETS.find((item) => item.id === id)!; set({ width: preset.width, height: preset.height }) }} />
        <Field label="Frame rate">
          <select className={field} value={doc.fps} onChange={(event) => set({ fps: Number(event.target.value) })} aria-label="Frame rate">
            {FPS_CHOICES.map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}
          </select>
        </Field>
        <Hint testId="project-summary">{doc.width} × {doc.height} at {doc.fps} fps. Select a clip to change it.</Hint>
      </Section>
      <Section title="Background">
        <Choice label="Background" value={doc.wallpaper ? "wallpaper" : "colour"} columns={2}
          options={[{ value: "colour", label: "Colour" }, { value: "wallpaper", label: "Wallpaper" }]}
          onChange={(kind) => set({ wallpaper: kind === "wallpaper" ? (doc.wallpaper ?? DEFAULT_WALLPAPER) : null })} />
        {doc.wallpaper
          ? <WallpaperPicker value={doc.wallpaper} onChange={(id) => set({ wallpaper: id })} />
          : <ColorField label="Colour" name="Background colour" value={doc.background} onChange={(value) => set({ background: value }, "background")} />}
        <Hint>Shows wherever clips don’t cover the frame: shrink or move a clip to see it.</Hint>
      </Section>
    </div>
  )
}

function ClipSettings({ editor, doc, clip, track, index, player }: { editor: VideoEditor; doc: VideoProject; clip: Clip; track: Track; index: number; player: PreviewPlayer | null }) {
  const locked = track.locked
  const set = (change: ClipChange, key?: string) => editor.commit((current) => updateClip(current, clip.id, change), key ? `${clip.id}:${key}` : undefined)
  const before = adjacentBefore(track, index)
  const media = clip.kind === "video" || clip.kind === "audio"
  const visual = clip.kind !== "audio"
  const name = clipLabel(doc, clip)
  const hasSound = clip.kind === "audio" || (clip.kind === "video" && doc.assets[clip.assetId]?.hasAudio)
  return (
    <div role="region" aria-label="Clip settings" data-clip-settings={clip.id}>
      <Section title={clip.kind === "text" ? "Title" : clip.kind === "image" ? "Image" : clip.kind === "audio" ? "Sound" : "Video"}>
        <Meta title={name}>{name} · {track.name}{locked ? " · locked" : ""}</Meta>
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Start" suffix="s" value={clip.start} min={0} max={48 * 3600} step={0.1} disabled onChange={() => undefined} />
          <NumberInput name="Duration" suffix="s" value={clip.duration} min={0.1} max={3600} step={0.1} disabled={locked || media} onChange={(value) => set({ duration: value }, "duration")} />
        </div>
        {media && <Hint>Drag the clip’s edges on the timeline to trim it.</Hint>}
      </Section>

      {clip.kind === "text" && (
        <Section title="Text">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="sr-only">Text</span>
            <textarea className={cn(field, "h-16 resize-none py-2 leading-4 @4xl:h-16")} value={clip.text} maxLength={500} disabled={locked} onChange={(event) => set({ text: event.target.value }, "text")} aria-label="Text" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Font">
              <select className={field} value={clip.font} disabled={locked} onChange={(event) => set({ font: event.target.value as "sans" })} aria-label="Font">
                <option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option>
              </select>
            </Field>
            <NumberInput name="Text size" label="Size" suffix="px" value={clip.size} min={8} max={600} disabled={locked} onChange={(value) => set({ size: value }, "size")} />
          </div>
          <ColorField label="Colour" name="Text colour" value={clip.color} disabled={locked} onChange={(value) => set({ color: value }, "color")} />
          <div className="-my-1.5">
            <SwitchRow label="Bold" checked={clip.bold} disabled={locked} onChange={(value) => set({ bold: value })} />
            <SwitchRow label="Background box" checked={clip.box !== null} disabled={locked} onChange={(value) => set({ box: value ? "#000000" : null })} />
          </div>
          {clip.box !== null && (
            <div className="grid grid-cols-2 items-end gap-2">
              <ColorField label="Box colour" name="Box colour" value={clip.box} disabled={locked} onChange={(value) => set({ box: value }, "box")} />
              <Range name="Box opacity" value={clip.boxOpacity} min={0} max={1} step={0.05} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ boxOpacity: value }, "box-opacity")} />
            </div>
          )}
        </Section>
      )}

      {visual && (
        <Section title="Position" action={
          <TitleAction label="Reset position" title="Back to centred, full size and opaque" disabled={locked} onClick={() => set({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } })}>
            <RotateCcw className="size-3" aria-hidden="true" /> Reset
          </TitleAction>
        }>
          <div className="grid grid-cols-2 gap-2">
            <NumberInput name="X" suffix="px" value={clip.transform.x} min={-8192} max={8192} disabled={locked} onChange={(value) => set({ transform: { x: value } }, "x")} />
            <NumberInput name="Y" suffix="px" value={clip.transform.y} min={-8192} max={8192} disabled={locked} onChange={(value) => set({ transform: { y: value } }, "y")} />
            <NumberInput name="Scale" suffix="%" value={clip.transform.scale} scale={100} min={0.05} max={10} disabled={locked} onChange={(value) => set({ transform: { scale: value } }, "scale")} />
            <NumberInput name="Rotation" suffix="°" value={clip.transform.rotation} min={-360} max={360} disabled={locked} onChange={(value) => set({ transform: { rotation: value } }, "rotation")} />
          </div>
          <Range name="Opacity" value={clip.transform.opacity} min={0} max={1} step={0.01} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ transform: { opacity: value } }, "opacity")} />
          {clip.kind !== "text" && (
            <More id="crop" label="Crop">
              <div className="grid grid-cols-2 gap-2">
                {(["left", "right", "top", "bottom"] as const).map((side) => (
                  <NumberInput key={side} name={`Crop ${side}`} label={side[0].toUpperCase() + side.slice(1)} suffix="%" value={clip.crop[side]} scale={100} min={0} max={0.9} disabled={locked} onChange={(value) => set({ crop: { [side]: value } }, `crop-${side}`)} />
                ))}
              </div>
            </More>
          )}
        </Section>
      )}

      {clip.kind !== "text" && <MotionSettings editor={editor} clip={clip} locked={locked} player={player} />}

      {media && (
        <Section title={clip.kind === "audio" ? "Speed and volume" : "Speed and sound"}>
          <Field label="Speed">
            <select className={field} value={String(clip.speed)} disabled={locked} onChange={(event) => set({ speed: Number(event.target.value) })} aria-label="Speed">
              {[...new Set([1, ...SPEED_PRESETS, clip.speed])].sort((a, b) => a - b).map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
            </select>
          </Field>
          {hasSound
            ? <Range name="Volume" value={clip.volume} min={0} max={2} step={0.05} disabled={locked} format={(value) => `${Math.round(value * 100)}%`} onChange={(value) => set({ volume: value }, "volume")} />
            : <Hint>This video has no sound.</Hint>}
          {clip.kind === "video" && hasSound && clip.volume > 0 && (
            <button type="button" className={cn(softButton, "w-full")} disabled={locked} onClick={() => editor.commit((current) => detachAudio(current, clip.id)?.doc ?? current)} title="Move this video's sound onto an audio track, so it can be trimmed, moved and mixed on its own">
              Separate audio
            </button>
          )}
        </Section>
      )}

      <Section title="Fades">
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Fade in" suffix="s" value={clip.fadeIn} min={0} max={Math.min(MAX_FADE, clip.duration)} step={0.1} disabled={locked} onChange={(value) => set({ fadeIn: value }, "fade-in")} />
          <NumberInput name="Fade out" suffix="s" value={clip.fadeOut} min={0} max={Math.min(MAX_FADE, clip.duration)} step={0.1} disabled={locked} onChange={(value) => set({ fadeOut: value }, "fade-out")} />
        </div>
        <Hint>{clip.kind === "audio" ? "Fades the sound in and out." : "Fades the picture (and its sound) from and to what’s underneath."}</Hint>
      </Section>

      <Section title="Transition in">
        {before ? (
          <>
            <Field label={<>From “{clipLabel(doc, before)}”</>}>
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
            </Field>
            {clip.transition && <NumberInput name="Transition length" label="Length" suffix="s" value={clip.transition.duration} min={0.1} max={maxTransition(before, clip)} step={0.1} disabled={locked} onChange={(value) => set({ transition: { kind: clip.transition!.kind, duration: value } }, "transition")} />}
          </>
        ) : (
          <Hint>Snap this clip to the end of another on the same track to add a crossfade, a dip to black or a zoom through.</Hint>
        )}
      </Section>
    </div>
  )
}

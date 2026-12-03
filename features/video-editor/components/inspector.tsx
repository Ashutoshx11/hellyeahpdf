"use client"

import * as React from "react"

import { SPEED_PRESETS } from "@/lib/media/model/video-edit"
import { cn } from "@/lib/utils"

import {
  adjacentBefore, FPS_CHOICES, MAX_FADE, maxTransition, SIZE_PRESETS, updateClip, updateProject,
  type Clip, type ClipChange, type Track, type VideoProject,
} from "../model/document"
import type { VideoEditor } from "../hooks/use-video-editor"
import { clipLabel } from "./timeline"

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
    <fieldset className="space-y-2 border-t border-border px-3 py-3 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p className="text-[11px] font-semibold" aria-hidden="true">{title}</p>
      {children}
    </fieldset>
  )
}

/** Settings of the selected clip, or of the project when nothing is selected. */
export function Inspector({ editor, doc }: { editor: VideoEditor; doc: VideoProject }) {
  const selected = editor.selected
  if (!selected) return <ProjectSettings editor={editor} doc={doc} />
  return <ClipSettings key={selected.clip.id} editor={editor} doc={doc} clip={selected.clip} track={selected.track} index={selected.index} />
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

function ClipSettings({ editor, doc, clip, track, index }: { editor: VideoEditor; doc: VideoProject; clip: Clip; track: Track; index: number }) {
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
                <option value="crossfade">Crossfade</option>
                <option value="dip">Dip to black</option>
              </select>
            </label>
            {clip.transition && <NumberInput name="Transition length" suffix="s" value={clip.transition.duration} min={0.1} max={maxTransition(before, clip)} step={0.1} disabled={locked} onChange={(value) => set({ transition: { kind: clip.transition!.kind, duration: value } }, "transition")} />}
          </>
        ) : (
          <p className="text-[10px] leading-4 text-muted-foreground">Put this clip right after another on the same track (snap it to the end) to add a crossfade or a dip to black.</p>
        )}
      </Group>
    </div>
  )
}

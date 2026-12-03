"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, Copy, Trash2 } from "lucide-react"

import type { FrameId } from "@/lib/graphics/device-frames"
import {
  CAMERA_MOVES, SCENE_KINDS, TRANSITIONS,
  type Background, type Brand, type CameraMove, type FeatureScene, type LaunchProject, type MediaAsset, type Music, type Scene, type Transition,
} from "@/lib/motion/project"
import { NO_MEDIA, renderLaunchFrame } from "@/lib/motion/render"
import { fitScenes, planMusic, totalDuration } from "@/lib/motion/timing"
import { cn } from "@/lib/utils"

import { applyTemplate, createLaunchProject, makeId, TEMPLATES } from "../model/templates"
import { AspectChoice, BackgroundPanel, FontSelect, MediaSlot, TextMotion, ThemeChoice } from "./shared-panels"
import { Choice, ColorRow, Section, SliderRow, SwitchRow, TextField, clock, seconds, softButton, toolButton } from "./ui"

export type Tab = "scene" | "style" | "music"

type Commit = (change: (doc: LaunchProject) => LaunchProject, key?: string) => void

const FRAME_OPTIONS: { value: FrameId; label: string }[] = [
  { value: "browser-dark", label: "Browser" }, { value: "browser-light", label: "Light" }, { value: "laptop", label: "Laptop" }, { value: "monitor", label: "Monitor" },
  { value: "phone", label: "Phone" }, { value: "tablet", label: "Tablet" }, { value: "card", label: "Card" },
]

function TemplateThumb({ id }: { id: string }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext("2d")
    if (!element || !ctx) return
    renderLaunchFrame(ctx, { width: element.width, height: element.height }, createLaunchProject(id), NO_MEDIA, 2.2)
  }, [id])
  return <canvas ref={canvas} width={320} height={180} aria-hidden="true" className="aspect-video w-full rounded-md" />
}

export function LaunchInspector({ doc, tab, onTab, selected, onSelect, commit, addMedia, onPickMusic }: {
  doc: LaunchProject
  tab: Tab
  onTab: (tab: Tab) => void
  selected: string | null
  onSelect: (id: string | null) => void
  commit: Commit
  /** Reads a file into the project, returning its id (null if it couldn't be read; the page says why). */
  addMedia: (file: File, kinds: MediaAsset["kind"][]) => Promise<MediaAsset | null>
  onPickMusic: () => void
}) {
  const tabs: { id: Tab; label: string }[] = [{ id: "scene", label: "Scene" }, { id: "style", label: "Style" }, { id: "music", label: "Music" }]
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 border-b border-border bg-card/95 px-3 py-2 backdrop-blur" role="tablist" aria-label="Inspector">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-foreground/[0.04] p-0.5">
          {tabs.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => onTab(item.id)} data-testid={`tab-${item.id}`}
              className={cn("h-11 rounded-md text-[12px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7", tab === item.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" className="divide-y divide-border/70">
        {tab === "scene" && <ScenePanel doc={doc} selected={selected} onSelect={onSelect} commit={commit} addMedia={addMedia} />}
        {tab === "style" && <StylePanel doc={doc} commit={commit} addMedia={addMedia} />}
        {tab === "music" && <MusicPanel doc={doc} commit={commit} onPickMusic={onPickMusic} />}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- scene */

function ScenePanel({ doc, selected, onSelect, commit, addMedia }: { doc: LaunchProject; selected: string | null; onSelect: (id: string | null) => void; commit: Commit; addMedia: (file: File, kinds: MediaAsset["kind"][]) => Promise<MediaAsset | null> }) {
  const index = Math.max(0, doc.scenes.findIndex((scene) => scene.id === selected))
  const scene = doc.scenes[index]
  if (!scene) return <p className="p-4 text-[12px] text-muted-foreground">No scenes yet. Add one from the timeline.</p>
  const update = (change: Partial<Scene>, key?: string) => commit((current) => ({ ...current, scenes: current.scenes.map((item) => (item.id === scene.id ? ({ ...item, ...change } as Scene) : item)) }), key ? `${key}-${scene.id}` : undefined)
  const move = (by: number) => commit((current) => {
    const scenes = [...current.scenes]
    const [item] = scenes.splice(index, 1)
    scenes.splice(Math.min(scenes.length, Math.max(0, index + by)), 0, item)
    return { ...current, scenes }
  })
  const kind = SCENE_KINDS.find((item) => item.id === scene.kind)!

  return (
    <>
      <Section title={`${kind.label} · scene ${index + 1} of ${doc.scenes.length}`} action={
        <div className="-my-2 flex items-center">
          <button type="button" className={toolButton} aria-label="Move earlier" disabled={index === 0} onClick={() => move(-1)}><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Move later" disabled={index === doc.scenes.length - 1} onClick={() => move(1)}><ArrowRight className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Duplicate scene" onClick={() => {
            const copy = { ...structuredClone(scene), id: makeId() }
            commit((current) => ({ ...current, scenes: [...current.scenes.slice(0, index + 1), copy, ...current.scenes.slice(index + 1)] }))
            onSelect(copy.id)
          }}><Copy className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} aria-label="Delete scene" disabled={doc.scenes.length <= 1} onClick={() => {
            commit((current) => ({ ...current, scenes: current.scenes.filter((item) => item.id !== scene.id) }))
            onSelect(doc.scenes[index + 1]?.id ?? doc.scenes[index - 1]?.id ?? null)
          }}><Trash2 className="size-3.5" aria-hidden="true" /></button>
        </div>
      }>
        <SceneFields scene={scene} update={update} doc={doc} addMedia={addMedia} />
      </Section>
      <Section title="Motion">
        <TextMotion preset={scene.text.preset} duration={scene.text.duration} easing={scene.text.easing}
          onPreset={(preset) => update({ text: { ...scene.text, preset } })}
          onDuration={(duration) => update({ text: { ...scene.text, duration } }, "text-duration")}
          onEasing={(easing) => update({ text: { ...scene.text, easing } })} />
        {scene.kind === "feature" && (
          <Choice<CameraMove> label="Camera" value={scene.camera} onChange={(camera) => update({ camera })} columns={3} options={CAMERA_MOVES.map((item) => ({ value: item.id, label: item.label }))} />
        )}
        {index > 0 && <Choice<Transition> label="Transition in" value={scene.transition} onChange={(transition) => update({ transition })} options={TRANSITIONS.map((item) => ({ value: item.id, label: item.label }))} />}
        <SliderRow label="Scene length" value={scene.duration} min={1} max={20} step={0.1} format={seconds} onChange={(duration) => update({ duration }, "duration")} />
      </Section>
    </>
  )
}

function SceneFields({ scene, update, doc, addMedia }: { scene: Scene; update: (change: Partial<Scene>, key?: string) => void; doc: LaunchProject; addMedia: (file: File, kinds: MediaAsset["kind"][]) => Promise<MediaAsset | null> }) {
  const field = (label: string, key: string, value: string, options: { multiline?: boolean; max?: number; placeholder?: string } = {}) => (
    <TextField label={label} value={value} multiline={options.multiline} maxLength={options.max} placeholder={options.placeholder} testId={`field-${key}`}
      onChange={(next) => update({ [key]: next } as Partial<Scene>, `text-${key}`)} />
  )
  switch (scene.kind) {
    case "title": return <>{field("Eyebrow", "eyebrow", scene.eyebrow, { max: 60, placeholder: "Optional" })}{field("Title", "title", scene.title, { multiline: true, max: 140 })}{field("Subtitle", "subtitle", scene.subtitle, { multiline: true, max: 240 })}</>
    case "feature": return <FeatureFields scene={scene} update={update} doc={doc} addMedia={addMedia} field={field} />
    case "grid": return (
      <>
        {field("Headline", "headline", scene.headline, { max: 140 })}
        {scene.items.map((item, index) => (
          <div key={index} className="space-y-2 rounded-xl border border-border/80 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted-foreground">Item {index + 1}</span>
              {scene.items.length > 2 && <button type="button" className={cn(toolButton, "-my-2 -mr-1.5")} aria-label={`Remove item ${index + 1}`} onClick={() => update({ items: scene.items.filter((_, other) => other !== index) })}><Trash2 className="size-3" aria-hidden="true" /></button>}
            </div>
            <TextField label="Title" value={item.title} maxLength={60} onChange={(title) => update({ items: scene.items.map((other, at) => (at === index ? { ...other, title } : other)) }, `item-title-${index}`)} />
            <TextField label="Text" value={item.text} maxLength={140} onChange={(text) => update({ items: scene.items.map((other, at) => (at === index ? { ...other, text } : other)) }, `item-text-${index}`)} />
          </div>
        ))}
        {scene.items.length < 4 && <button type="button" className={cn(softButton, "w-full")} onClick={() => update({ items: [...scene.items, { title: "Another feature", text: "One short line." }] })}>Add item</button>}
      </>
    )
    case "quote": return <>{field("Quote", "quote", scene.quote, { multiline: true, max: 280 })}{field("Name", "author", scene.author, { max: 80 })}{field("Role", "role", scene.role, { max: 100 })}</>
    case "stat": return <>{field("Number", "value", scene.value, { max: 24, placeholder: "10,000+" })}{field("Label", "label", scene.label, { max: 100 })}{field("Caption", "caption", scene.caption, { multiline: true, max: 200, placeholder: "Optional" })}</>
    case "outro": return <>{field("Title", "title", scene.title, { multiline: true, max: 140 })}{field("Call to action", "cta", scene.cta, { max: 40 })}{field("Address", "url", scene.url, { max: 80 })}</>
  }
}

function FeatureFields({ scene, update, doc, addMedia, field }: {
  scene: FeatureScene
  update: (change: Partial<Scene>, key?: string) => void
  doc: LaunchProject
  addMedia: (file: File, kinds: MediaAsset["kind"][]) => Promise<MediaAsset | null>
  field: (label: string, key: string, value: string, options?: { multiline?: boolean; max?: number; placeholder?: string }) => React.ReactNode
}) {
  const asset = scene.mediaId ? doc.media[scene.mediaId] ?? null : null
  return (
    <>
      <MediaSlot label="Screenshot or clip" asset={asset} accept="image/*,video/mp4,video/webm,video/quicktime" testId="feature-media-input"
        onPick={(file) => void addMedia(file, ["image", "video"]).then((added) => { if (added) update({ mediaId: added.id }) })}
        onRemove={() => update({ mediaId: null })} />
      {field("Headline", "headline", scene.headline, { multiline: true, max: 140 })}
      {field("Subtitle", "subtitle", scene.subtitle, { multiline: true, max: 240 })}
      <Choice<FrameId> label="Device" value={scene.frame} onChange={(frame) => update({ frame })} columns={4} options={FRAME_OPTIONS} />
      {scene.frame.startsWith("browser") && field("Address bar", "address", scene.address, { max: 120 })}
      <Choice<FeatureScene["layout"]> label="Layout" value={scene.layout} onChange={(layout) => update({ layout })} options={[{ value: "left", label: "Device left" }, { value: "right", label: "Device right" }, { value: "center", label: "Stacked" }]} />
    </>
  )
}

/* ------------------------------------------------------------- style */

function StylePanel({ doc, commit, addMedia }: { doc: LaunchProject; commit: Commit; addMedia: (file: File, kinds: MediaAsset["kind"][]) => Promise<MediaAsset | null> }) {
  const brand = (change: Partial<Brand>, key?: string) => commit((current) => ({ ...current, brand: { ...current.brand, ...change } }), key)
  const background = (value: Background, key?: string) => commit((current) => ({ ...current, background: value }), key)
  const logo = doc.brand.logoId ? doc.media[doc.brand.logoId] ?? null : null
  const backgroundImage = doc.background.imageId ? doc.media[doc.background.imageId] ?? null : null
  return (
    <>
      <Section title="Template">
        <div className="grid grid-cols-2 gap-2" role="list">
          {TEMPLATES.map((template) => (
            <button key={template.id} type="button" role="listitem" aria-pressed={doc.template === template.id} title={template.description} data-testid={`template-${template.id}`}
              onClick={() => commit((current) => applyTemplate(current, template.id))}
              className={cn("group/template rounded-xl border p-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", doc.template === template.id ? "border-foreground/40 bg-foreground/[0.06]" : "border-border hover:border-foreground/25")}>
              <TemplateThumb id={template.id} />
              <span className="mt-1.5 block px-0.5 text-[11px] font-medium">{template.name}</span>
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">A template replaces the scenes and the look. Your screenshots, logo and music stay. Undo brings the old ones back.</p>
      </Section>
      <Section title="Format">
        <AspectChoice value={doc.aspect} onChange={(aspect) => commit((current) => ({ ...current, aspect }))} />
        <TextField label="Project name" value={doc.name} maxLength={120} onChange={(name) => commit((current) => ({ ...current, name }), "name")} />
      </Section>
      <Section title="Brand">
        <ThemeChoice value={doc.brand.theme} onChange={(theme) => brand({ theme })} />
        <ColorRow label="Accent" value={doc.brand.accent} onChange={(accent) => brand({ accent }, "accent")} />
        <FontSelect value={doc.brand.font} onChange={(font) => brand({ font })} />
        <MediaSlot label="Logo" asset={logo} accept="image/*" testId="logo-input"
          onPick={(file) => void addMedia(file, ["image"]).then((added) => { if (added) brand({ logoId: added.id }) })}
          onRemove={() => brand({ logoId: null })} />
        {logo && <SwitchRow label="Show the logo in the corner" checked={doc.brand.logoCorner} onChange={(logoCorner) => brand({ logoCorner })} />}
      </Section>
      <Section title="Background">
        <BackgroundPanel value={doc.background} onChange={background} image={backgroundImage}
          onPickImage={(file) => void addMedia(file, ["image"]).then((added) => { if (added) background({ ...doc.background, kind: "image", imageId: added.id }) })} />
      </Section>
      <Section title="Transitions">
        <SliderRow label="Transition length" value={doc.transitionLength} min={0.2} max={1.5} step={0.05} format={seconds} onChange={(transitionLength) => commit((current) => ({ ...current, transitionLength }), "transition-length")} />
      </Section>
    </>
  )
}

/* ------------------------------------------------------------- music */

function MusicPanel({ doc, commit, onPickMusic }: { doc: LaunchProject; commit: Commit; onPickMusic: () => void }) {
  const music = doc.music
  const asset = music ? doc.media[music.assetId] ?? null : null
  const length = totalDuration(doc.scenes, doc.transitionLength)
  const set = (change: Partial<Music>, key?: string) => commit((current) => (current.music ? { ...current, music: { ...current.music, ...change } } : current), key)
  if (!music || !asset) {
    return (
      <Section title="Music">
        <p className="text-[12px] leading-5 text-muted-foreground">Add a song from your device. It’s cut or looped to fit the video, with fades at both ends. Nothing is uploaded.</p>
        <button type="button" className={cn(softButton, "w-full")} onClick={onPickMusic} data-testid="add-music">Choose a music file</button>
      </Section>
    )
  }
  const pieces = planMusic(asset.duration, length, music.offset)
  const fit = pieces.length > 1 ? `The song plays ${pieces.length} times with ${pieces.length - 1} smooth crossfade${pieces.length > 2 ? "s" : ""} to cover ${clock(length)}.` : `The song is cut at ${clock(length)} and fades out over ${music.fadeOut.toFixed(1)} s.`
  return (
    <>
      <Section title="Music">
        <MediaSlot label="Song" asset={asset} accept="audio/*" onPick={() => onPickMusic()} onRemove={() => commit((current) => ({ ...current, music: null }))} />
        <p className="text-[11px] leading-4 text-muted-foreground" data-testid="music-fit">{fit}</p>
        <SliderRow label="Volume" value={Math.round(music.volume * 100)} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => set({ volume: v / 100 }, "music-volume")} />
        <SliderRow label="Start the song at" value={music.offset} min={0} max={Math.max(0, Math.floor(asset.duration - 1))} step={0.5} format={clock} onChange={(offset) => set({ offset }, "music-offset")} />
        <SliderRow label="Fade in" value={music.fadeIn} min={0} max={5} step={0.1} format={seconds} onChange={(fadeIn) => set({ fadeIn }, "music-fade-in")} />
        <SliderRow label="Fade out" value={music.fadeOut} min={0} max={8} step={0.1} format={seconds} onChange={(fadeOut) => set({ fadeOut }, "music-fade-out")} />
      </Section>
      {asset.duration - music.offset >= 6 && asset.duration - music.offset <= 90 && Math.abs(asset.duration - music.offset - length) > 0.5 && (
        <Section title="Auto-fit">
          <p className="text-[11px] leading-4 text-muted-foreground">Stretch or shorten every scene evenly so the video ends with the song ({clock(asset.duration - music.offset)}).</p>
          <button type="button" className={cn(softButton, "w-full")} onClick={() => commit((current) => ({ ...current, scenes: fitScenes(current.scenes, asset.duration - music.offset, current.transitionLength) }))}>Fit scenes to the song</button>
        </Section>
      )}
    </>
  )
}

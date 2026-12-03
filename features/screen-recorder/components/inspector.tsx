"use client"

import * as React from "react"
import { ArrowLeft, ImagePlus, Trash2, Upload } from "lucide-react"

import { cn } from "@/lib/utils"

import { WALLPAPERS, wallpaperCss } from "../model/layout"
import { MAX_SPEED, MIN_SPEED, type Annotation, type Aspect, type Background, type CameraPosition, type CameraStyle, type Resolution, type ScreenProject, type Shadow, type Style, type ZoomEasing } from "../model/project"
import { setSpeed } from "../model/timeline"
import { SpeedRampRow } from "./speed-ramp-row"
import { defaultRamp, EASING_LABEL, ZOOM_DEPTHS } from "../model/zoom"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { clipsOf, removeClip } from "../model/takes"
import { CaptionsPanel } from "./captions-panel"
import { ChromaSection, LooksGallery, LookSections } from "./look-panel"
import { CameraModeChoice, ClipEditor, MusicPanel } from "./full-video"
import { Choice, ColorRow, Section, SliderRow, softButton, SwitchRow, clock } from "./ui"

type Tab = "style" | "camera" | "captions" | "music"

export function Inspector({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const [tab, setTab] = React.useState<Tab>("style")
  if (editor.selection?.lane === "clip") return <ClipEditor editor={editor} doc={doc} id={editor.selection.id} />
  if (editor.selection) return <ItemEditor editor={editor} doc={doc} />
  return (
    <div className="flex min-h-0 flex-col">
      <div className="sticky top-0 z-10 border-b border-border bg-card/95 p-2 backdrop-blur" role="tablist" aria-label="Settings">
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-foreground/[0.05] p-0.5">
          {(["style", "camera", "captions", "music"] as Tab[]).map((value) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
              className={cn("h-10 rounded-md text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7", tab === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {value === "style" ? "Style" : value === "camera" ? "Camera" : value === "captions" ? "Captions" : "Music"}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" className="divide-y divide-border/70">
        {tab === "style" && <StylePanel editor={editor} doc={doc} onNotice={onNotice} />}
        {tab === "camera" && <CameraPanel editor={editor} doc={doc} onNotice={onNotice} />}
        {tab === "captions" && <CaptionsPanel editor={editor} doc={doc} onNotice={onNotice} />}
        {tab === "music" && <MusicPanel editor={editor} doc={doc} onNotice={onNotice} />}
      </div>
    </div>
  )
}

/** Style changes: a drag shows as it goes and lands as one undo step. */
function useStyle(editor: ScreenEditor, doc: ScreenProject) {
  const live = (patch: Partial<Style>) => editor.preview({ ...(editor.present ?? doc), style: { ...(editor.present ?? doc).style, ...patch } })
  const set = (patch: Partial<Style>, key?: string) => editor.commit((value) => ({ ...value, style: { ...value.style, ...patch } }), key)
  return { live, set }
}

function StylePanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const { live, set } = useStyle(editor, doc)
  const style = doc.style
  const background = style.background
  const imageInput = React.useRef<HTMLInputElement>(null)
  const kind = background.kind

  async function chooseImage(file: File) {
    try {
      const asset = await editor.addImage(file)
      editor.commit((value) => ({ ...value, images: { ...value.images, [asset.id]: asset }, style: { ...value.style, background: { kind: "image", assetId: asset.id } } }))
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "The image couldn’t be used.", true)
    }
  }

  const setBackground = (next: Background) => set({ background: next })
  return (
    <>
      <LooksGallery editor={editor} doc={doc} />
      <Section title="Background">
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" tabIndex={-1} aria-label="Choose a background image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void chooseImage(file) }} />
        <Choice<Background["kind"]> label="Kind" hideLabel value={kind} onChange={(value) => {
          if (value === kind) return
          if (value === "wallpaper") setBackground({ kind: "wallpaper", id: "dusk" })
          else if (value === "solid") setBackground({ kind: "solid", color: "#111827" })
          else if (value === "gradient") setBackground({ kind: "gradient", from: "#6366f1", to: "#ec4899", angle: 135 })
          else imageInput.current?.click()
        }} options={[{ value: "wallpaper", label: "Wallpaper" }, { value: "solid", label: "Colour" }, { value: "gradient", label: "Gradient" }, { value: "image", label: "Image" }]} />
        {kind === "wallpaper" && (
          <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Wallpaper">
            {WALLPAPERS.map((paper) => (
              <button key={paper.id} type="button" role="radio" aria-checked={background.kind === "wallpaper" && background.id === paper.id} aria-label={paper.name} title={paper.name}
                onClick={() => setBackground({ kind: "wallpaper", id: paper.id })}
                className={cn("aspect-square rounded-lg shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] outline-none ring-offset-2 ring-offset-card transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring", background.kind === "wallpaper" && background.id === paper.id && "ring-2 ring-foreground/70")}
                style={{ background: wallpaperCss(paper) }} />
            ))}
          </div>
        )}
        {background.kind === "solid" && <ColorRow label="Colour" value={background.color} onChange={(color) => setBackground({ kind: "solid", color })} swatches={["#ffffff", "#f4f4f5", "#111827", "#0b0d12", "#1e3a8a", "#064e3b", "#7c2d12", "#581c87"]} />}
        {background.kind === "gradient" && (
          <>
            <ColorRow label="From" value={background.from} onChange={(from) => setBackground({ ...background, from })} swatches={["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#111827"]} />
            <ColorRow label="To" value={background.to} onChange={(to) => setBackground({ ...background, to })} swatches={["#ec4899", "#8b5cf6", "#22d3ee", "#facc15", "#f97316", "#374151"]} />
            <SliderRow label="Angle" value={background.angle} min={0} max={360} step={5} format={(value) => `${value}°`} onChange={(angle) => live({ background: { ...background, angle } })} onCommit={(angle) => set({ background: { ...background, angle } })} />
          </>
        )}
        {background.kind === "image" && (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{doc.images[background.assetId]?.name}</span>
            <button type="button" className={softButton} onClick={() => imageInput.current?.click()}><Upload className="size-3.5" aria-hidden="true" /> Replace</button>
          </div>
        )}
      </Section>

      <Section title="Frame">
        <SliderRow label="Padding" value={style.padding} min={0} max={25} step={0.5} format={(value) => `${value}%`} onChange={(padding) => live({ padding })} onCommit={(padding) => set({ padding })} />
        <SliderRow label="Roundness" value={style.radius} min={0} max={60} format={(value) => `${value}px`} onChange={(radius) => live({ radius })} onCommit={(radius) => set({ radius })} />
        <SliderRow label="Inset" value={style.inset} min={0} max={15} step={0.5} format={(value) => `${value}%`} onChange={(inset) => live({ inset })} onCommit={(inset) => set({ inset })} />
        <Choice<Shadow> label="Shadow" value={style.shadow} onChange={(shadow) => set({ shadow })} options={[{ value: "none", label: "None" }, { value: "light", label: "Light" }, { value: "medium", label: "Medium" }, { value: "strong", label: "Strong" }]} />
      </Section>

      <LookSections editor={editor} doc={doc} />

      <Section title="Output">
        <Choice<Aspect> label="Aspect ratio" value={style.aspect} onChange={(aspect) => set({ aspect })} options={(["16:9", "9:16", "1:1", "4:3"] as Aspect[]).map((value) => ({ value, label: value }))} />
        <Choice<Resolution> label="Resolution" value={style.resolution} onChange={(resolution) => set({ resolution })} options={[{ value: 720, label: "720p" }, { value: 1080, label: "1080p" }, { value: 1440, label: "1440p" }, { value: 2160, label: "4K" }]} />
        <SwitchRow label="Motion blur on zooms" checked={style.motionBlur} onChange={(motionBlur) => set({ motionBlur })} />
      </Section>

      {(doc.sources.screen?.hasAudio || doc.sources.mic) && (
        <Section title="Sound">
          {doc.sources.screen?.hasAudio && <SliderRow label="Recording" value={Math.round(style.screenVolume * 100)} min={0} max={200} step={5} format={(value) => `${value}%`} onChange={(value) => live({ screenVolume: value / 100 })} onCommit={(value) => set({ screenVolume: value / 100 })} />}
          {doc.sources.mic && <SliderRow label="Microphone" value={Math.round(style.micVolume * 100)} min={0} max={200} step={5} format={(value) => `${value}%`} onChange={(value) => live({ micVolume: value / 100 })} onCommit={(value) => set({ micVolume: value / 100 })} />}
        </Section>
      )}
    </>
  )
}

const POSITION_GRID: (CameraPosition | null)[] = ["top-left", "top", "top-right", "left", null, "right", "bottom-left", "bottom", "bottom-right"]

function CameraPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  const camera = doc.style.camera
  const liveCam = (patch: Partial<CameraStyle>) => editor.preview({ ...(editor.present ?? doc), style: { ...(editor.present ?? doc).style, camera: { ...(editor.present ?? doc).style.camera, ...patch } } })
  const setCam = (patch: Partial<CameraStyle>) => editor.commit((value) => ({ ...value, style: { ...value.style, camera: { ...value.style.camera, ...patch } } }))
  const picker = <input ref={input} type="file" accept="video/*" className="sr-only" tabIndex={-1} aria-label="Choose a camera video" onChange={(event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setBusy(true)
    editor.importCamera(file).catch((error: unknown) => onNotice(error instanceof Error ? error.message : "That video couldn’t be used.", true)).finally(() => setBusy(false))
  }} />
  if (!doc.sources.camera) {
    return (
      <Section title="Camera">
        {picker}
        <p className="text-[11px] leading-5 text-muted-foreground">This take has no camera. Turn the camera on before recording, or add a webcam video that starts with the recording.</p>
        <button type="button" className={softButton} disabled={busy} onClick={() => input.current?.click()}><ImagePlus className="size-3.5" aria-hidden="true" /> {busy ? "Adding…" : "Add camera video"}</button>
      </Section>
    )
  }
  return (
    <>
      <Section title="Camera" action={<span className="max-w-32 truncate text-[10px] text-muted-foreground">{doc.sources.camera.name}</span>}>
        {picker}
        <SwitchRow label="Show camera" checked={camera.visible} onChange={(visible) => setCam({ visible })} />
        <fieldset>
          <legend className="mb-1.5 text-[11px] text-muted-foreground">Position</legend>
          <div className="grid w-32 grid-cols-3 gap-1 rounded-lg bg-foreground/[0.04] p-1" role="radiogroup" aria-label="Camera position">
            {POSITION_GRID.map((position, index) => position ? (
              <button key={position} type="button" role="radio" aria-checked={camera.position === position} aria-label={position.replace("-", " ")} title={position.replace("-", " ")} onClick={() => setCam({ position })}
                className="flex h-9 items-center justify-center rounded-md outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7">
                <span className={cn("size-2.5 rounded-full transition-colors", camera.position === position ? "bg-foreground" : "bg-foreground/20")} />
              </button>
            ) : <span key={index} />)}
          </div>
        </fieldset>
        <SliderRow label="Size" value={camera.size} min={10} max={45} format={(value) => `${value}%`} onChange={(size) => liveCam({ size })} onCommit={(size) => setCam({ size })} />
        <Choice label="Shape" value={camera.shape} onChange={(shape) => setCam({ shape })} options={[{ value: "circle", label: "Circle" }, { value: "rounded", label: "Rounded" }]} />
        {camera.shape === "rounded" && <SliderRow label="Roundness" value={camera.roundness} min={0} max={50} format={(value) => `${value}%`} onChange={(roundness) => liveCam({ roundness })} onCommit={(roundness) => setCam({ roundness })} />}
        <SwitchRow label="Mirror" checked={camera.mirror} onChange={(mirror) => setCam({ mirror })} />
        <SliderRow label="Border" value={camera.border} min={0} max={16} format={(value) => `${value}px`} onChange={(border) => liveCam({ border })} onCommit={(border) => setCam({ border })} />
        {camera.border > 0 && <ColorRow label="Border colour" value={camera.borderColor} onChange={(borderColor) => setCam({ borderColor })} swatches={["#ffffff", "#0b0d12", "#10b981", "#3b82f6", "#f43f5e", "#f59e0b"]} />}
      </Section>
      <ChromaSection editor={editor} doc={doc} />
      <Section title="Timing">
        <p className="text-[11px] leading-5 text-muted-foreground">Hide the camera for parts of the video with “Hide camera” on the timeline. It fades out and back in.</p>
        {doc.cameraHidden.length > 0 && <p className="text-[11px] text-muted-foreground tabular-nums">{doc.cameraHidden.length} hidden part{doc.cameraHidden.length === 1 ? "" : "s"}</p>}
      </Section>
    </>
  )
}

/** Editing the selected zoom, cut, speed change, annotation or hidden-camera part. */
function ItemEditor({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const selection = editor.selection!
  const close = () => editor.select(null)
  const remove = () => {
    editor.commit((value) => removeItem(value, selection.lane, selection.id))
    close()
  }
  let title = ""
  let body: React.ReactNode = null
  let range: { start: number; end: number } | undefined

  if (selection.lane === "zoom") {
    const zoom = doc.zooms.find((item) => item.id === selection.id)!
    range = zoom
    const update = (patch: Partial<typeof zoom>, key?: string) => editor.commit((value) => ({ ...value, zooms: value.zooms.map((item) => (item.id === zoom.id ? { ...item, ...patch } : item)) }), key)
    const live = (patch: Partial<typeof zoom>) => { const base = editor.present ?? doc; editor.preview({ ...base, zooms: base.zooms.map((item) => (item.id === zoom.id ? { ...item, ...patch } : item)) }) }
    title = "Zoom"
    body = (
      <>
        <Section title="Depth">
          <Choice label="Depth" hideLabel value={ZOOM_DEPTHS.includes(zoom.scale as never) ? zoom.scale : null} columns={3} onChange={(scale) => update({ scale, ramp: zoom.ramp === defaultRamp(zoom.scale) ? defaultRamp(scale) : zoom.ramp })} options={ZOOM_DEPTHS.map((value) => ({ value, label: `${value}×` }))} />
        </Section>
        <Section title="Motion">
          <Choice<ZoomEasing> label="Easing" value={zoom.easing} onChange={(easing) => update({ easing })} options={(["smooth", "snappy", "linear"] as ZoomEasing[]).map((value) => ({ value, label: EASING_LABEL[value] }))} />
          <SliderRow label="Transition" value={zoom.ramp} min={0.2} max={2} step={0.05} format={(value) => `${value.toFixed(2)} s`} onChange={(ramp) => live({ ramp })} onCommit={(ramp) => update({ ramp })} />
        </Section>
        <Section title="Target">
          <p className="text-[11px] leading-5 text-muted-foreground">Drag the box on the preview to choose what the zoom shows.</p>
          <p className="font-mono text-[11px] text-muted-foreground tabular-nums" data-testid="zoom-target">{Math.round(zoom.x * 100)}% · {Math.round(zoom.y * 100)}%</p>
        </Section>
      </>
    )
  } else if (selection.lane === "speed") {
    const speed = doc.speeds.find((item) => item.id === selection.id)!
    range = speed
    const change = (value: number, commit: boolean) => {
      const base = editor.present ?? doc
      const next = { ...base, speeds: setSpeed(base.speeds, speed.start, speed.end, value, speed.id, speed.ramp) }
      if (commit) editor.commit(next, "speed")
      else editor.preview(next)
    }
    title = "Speed"
    body = (
      <Section title="Speed">
        <Choice label="Preset" hideLabel value={speed.speed} columns={3} onChange={(value) => change(value, true)} options={[0.5, 0.75, 1.5, 2, 3, 4].map((value) => ({ value, label: `${value}×` }))} />
        <SliderRow label="Custom" value={speed.speed} min={MIN_SPEED} max={MAX_SPEED} step={0.05} format={(value) => `${value.toFixed(2)}×`} onChange={(value) => change(value, false)} onCommit={(value) => change(value, true)} />
        <SpeedRampRow editor={editor} doc={doc} region={speed} />
      </Section>
    )
  } else if (selection.lane === "cut") {
    const cut = doc.cuts.find((item) => item.id === selection.id)!
    range = cut
    title = "Cut"
    body = <Section title="Cut"><p className="text-[11px] leading-5 text-muted-foreground">This part is left out of the video. Drag its ends on the timeline, or restore it.</p></Section>
  } else if (selection.lane === "camera") {
    const hidden = doc.cameraHidden.find((item) => item.id === selection.id)!
    range = hidden
    title = "Camera hidden"
    body = <CameraModeChoice editor={editor} doc={doc} lane="camera" id={hidden.id} />
  } else if (selection.lane === "layout") {
    const split = doc.cameraLayouts!.find((item) => item.id === selection.id)!
    range = split
    title = "Split screen"
    body = <CameraModeChoice editor={editor} doc={doc} lane="layout" id={split.id} />
  } else {
    const annotation = doc.annotations.find((item) => item.id === selection.id)!
    range = annotation
    title = annotation.kind === "text" ? "Text" : annotation.kind === "arrow" ? "Arrow" : "Image"
    body = <AnnotationEditor editor={editor} doc={doc} annotation={annotation} />
  }

  return (
    <div className="flex min-h-0 flex-col" data-testid="item-editor">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-card/95 px-2 py-2 backdrop-blur">
        <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" aria-label="Back to settings" title="Back (Esc)" onClick={close}><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
        <h2 className="text-[12px] font-semibold">{title}</h2>
        {range && <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{clock(range.start)}–{clock(range.end)}</span>}
        <button type="button" className="ml-auto flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none hover:bg-red-500/10 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-red-400 @4xl:h-7" onClick={remove} title="Delete (Del)">
          <Trash2 className="size-3.5" aria-hidden="true" /> {selection.lane === "cut" ? "Restore" : selection.lane === "camera" ? "Show again" : "Delete"}
        </button>
      </div>
      <div className="divide-y divide-border/70">{body}</div>
    </div>
  )
}

export function removeItem(doc: ScreenProject, lane: NonNullable<ScreenEditor["selection"]>["lane"], id: string): ScreenProject {
  switch (lane) {
    case "zoom": return { ...doc, zooms: doc.zooms.filter((item) => item.id !== id) }
    case "cut": return { ...doc, cuts: doc.cuts.filter((item) => item.id !== id) }
    case "speed": return { ...doc, speeds: doc.speeds.filter((item) => item.id !== id) }
    case "camera": return { ...doc, cameraHidden: doc.cameraHidden.filter((item) => item.id !== id) }
    case "annotation": return { ...doc, annotations: doc.annotations.filter((item) => item.id !== id) }
    case "layout": return { ...doc, cameraLayouts: (doc.cameraLayouts ?? []).filter((item) => item.id !== id) }
    // The only take stays (start a new project instead).
    case "clip": return clipsOf(doc).some((clip) => clip.kind === "take" && clip.id !== id) ? removeClip(doc, id) : doc
  }
}

function AnnotationEditor({ editor, doc, annotation }: { editor: ScreenEditor; doc: ScreenProject; annotation: Annotation }) {
  const update = (patch: Partial<Annotation>, key?: string) => editor.commit((value) => ({ ...value, annotations: value.annotations.map((item) => (item.id === annotation.id ? ({ ...item, ...patch } as Annotation) : item)) }), key)
  const live = (patch: Partial<Annotation>) => { const base = editor.present ?? doc; editor.preview({ ...base, annotations: base.annotations.map((item) => (item.id === annotation.id ? ({ ...item, ...patch } as Annotation) : item)) }) }
  const stick = (
    <Section title="During zooms">
      <SwitchRow label="Stick to the screen" checked={annotation.stick} onChange={(value) => update({ stick: value })} />
      <p className="text-[11px] leading-5 text-muted-foreground">{annotation.stick ? "Moves with the zoom, so it stays on what it points at." : "Stays where it is on the finished frame."}</p>
    </Section>
  )
  if (annotation.kind === "text") {
    return (
      <>
        <Section title="Text">
          <textarea value={annotation.text} rows={2} maxLength={500} aria-label="Text" onChange={(event) => update({ text: event.target.value }, `text-${annotation.id}`)}
            className="w-full resize-none rounded-lg border border-border bg-background/50 px-2.5 py-2 text-[12px] outline-none focus:border-foreground/40 focus-visible:ring-1 focus-visible:ring-ring" />
          <SliderRow label="Size" value={Math.round(annotation.size * 1000) / 10} min={2} max={20} step={0.5} format={(value) => `${value}%`} onChange={(value) => live({ size: value / 100 })} onCommit={(value) => update({ size: value / 100 })} />
          <ColorRow label="Colour" value={annotation.color} onChange={(color) => update({ color })} />
          <SwitchRow label="Bold" checked={annotation.bold} onChange={(bold) => update({ bold })} />
          <SwitchRow label="Backdrop" checked={annotation.box} onChange={(box) => update({ box })} />
        </Section>
        <Section title="Animation">
          <Choice label="Animation" hideLabel value={annotation.animation} columns={5} onChange={(animation) => update({ animation })} options={[{ value: "none", label: "None" }, { value: "fade", label: "Fade" }, { value: "pop", label: "Pop" }, { value: "slide", label: "Slide" }, { value: "type", label: "Type" }]} />
        </Section>
        {stick}
      </>
    )
  }
  if (annotation.kind === "arrow") {
    return (
      <>
        <Section title="Arrow">
          <p className="text-[11px] leading-5 text-muted-foreground">Drag its two ends on the preview.</p>
          <ColorRow label="Colour" value={annotation.color} onChange={(color) => update({ color })} />
          <SliderRow label="Thickness" value={annotation.width} min={2} max={24} format={(value) => `${value}px`} onChange={(width) => live({ width })} onCommit={(width) => update({ width })} />
        </Section>
        {stick}
      </>
    )
  }
  return (
    <>
      <Section title="Image">
        <p className="truncate text-[11px] text-muted-foreground">{doc.images[annotation.assetId]?.name}</p>
        <SliderRow label="Width" value={Math.round(annotation.width * 100)} min={3} max={80} format={(value) => `${value}%`} onChange={(value) => live({ width: value / 100 })} onCommit={(value) => update({ width: value / 100 })} />
      </Section>
      {stick}
    </>
  )
}

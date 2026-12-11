"use client"

import * as React from "react"
import { ArrowLeft, MousePointer2, Plus, Sparkles, Trash2, ZoomIn } from "lucide-react"

import { PanelTabs } from "@/components/studio-editor/kit"
import { cn } from "@/lib/utils"

import { MAX_SPEED, MIN_SPEED, type Annotation, type ClickEffect, type ClickSound, type CursorKind, type CursorStyle, type ScreenProject, type Style, type ZoomEasing } from "../model/project"
import { CLICK_EFFECTS, CLICK_SOUNDS, CURSOR_KINDS, CURSOR_LABEL, cursorOf, EFFECT_LABEL, MAX_CLICK, MAX_CLICK_VOLUME, MAX_CURSOR_SIZE, MIN_CLICK, MIN_CURSOR_SIZE, SOUND_LABEL, zoomsForClicks } from "../model/cursor"
import { playsNone, setSpeed } from "../model/timeline"
import { SpeedRampRow } from "./speed-ramp-row"
import { defaultRamp, EASING_LABEL, ZOOM_DEPTHS } from "../model/zoom"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { clipsOf, removeClip } from "../model/takes"
import { CaptionsPanel } from "./captions-panel"
import { CameraModeChoice, ClipEditor, MusicPanel } from "./full-video"
import { PlayerContext } from "./player-context"
import { Choice, ColorRow, Section, SliderRow, softButton, SwitchRow, clock } from "./ui"

type Tab = "zoom" | "cursor" | "captions" | "audio"
// Four tabs: words only, so "Captions" fits the panel's narrowest width.
const TABS = [
  { value: "zoom", label: "Zoom" },
  { value: "cursor", label: "Clicks" },
  { value: "captions", label: "Captions" },
  { value: "audio", label: "Audio" },
] as const

/** What the right panel's Zoom tab can do: add a zoom at the playhead, or look for places to zoom. */
export type ZoomActions = { addZoom: () => void; suggestZooms: () => void; suggesting: boolean; addClick: () => void }

/** The right panel: Zoom · Captions · Audio, or the selected timeline item's settings. */
export function Inspector({ editor, doc, onNotice, zoomActions }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void; zoomActions: ZoomActions }) {
  const [tab, setTab] = React.useState<Tab>("zoom")
  const panelId = "sr-inspector-panel"
  let body: React.ReactNode
  if (editor.selection?.lane === "clip") body = <ClipEditor editor={editor} doc={doc} id={editor.selection.id} />
  else if (editor.selection) body = <ItemEditor editor={editor} doc={doc} />
  return (
    <aside aria-label="Properties" className="flex h-full min-h-0 flex-col bg-card/30">
      {body ?? (
        <>
          <div className="shrink-0 border-b border-border p-3">
            <PanelTabs label="Settings" idBase="sr-inspector" panelId={panelId} value={tab} tabs={TABS} onChange={setTab} />
          </div>
          <div id={panelId} role="tabpanel" aria-labelledby={`sr-inspector-tab-${tab}`} className="min-h-0 flex-1 @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:[scrollbar-gutter:stable]">
            {tab === "zoom" && <ZoomPanel editor={editor} doc={doc} actions={zoomActions} />}
            {tab === "cursor" && <CursorPanel editor={editor} doc={doc} onNotice={onNotice} addClick={zoomActions.addClick} />}
            {tab === "captions" && <CaptionsPanel editor={editor} doc={doc} onNotice={onNotice} />}
            {tab === "audio" && <AudioPanel editor={editor} doc={doc} onNotice={onNotice} />}
          </div>
        </>
      )}
    </aside>
  )
}

/** Style changes: a drag shows as it goes and lands as one undo step. */
function useStyle(editor: ScreenEditor, doc: ScreenProject) {
  const live = (patch: Partial<Style>) => editor.preview({ ...(editor.present ?? doc), style: { ...(editor.present ?? doc).style, ...patch } })
  const set = (patch: Partial<Style>, key?: string) => editor.commit((value) => ({ ...value, style: { ...value.style, ...patch } }), key)
  return { live, set }
}

/** The project's zooms, to jump to and edit, and how zooms move. */
function ZoomPanel({ editor, doc, actions }: { editor: ScreenEditor; doc: ScreenProject; actions: ZoomActions }) {
  const { set } = useStyle(editor, doc)
  const player = React.useContext(PlayerContext)
  return (
    <>
      <Section id="zooms" title="Zooms" action={<span className="text-[11px] text-muted-foreground tabular-nums">{doc.zooms.length}</span>}>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={softButton} onClick={actions.addZoom} title="Add a zoom at the playhead"><Plus className="size-3.5" aria-hidden="true" /> Add zoom</button>
          <button type="button" className={softButton} onClick={actions.suggestZooms} disabled={actions.suggesting} title="Look for places where the picture changes in one area">
            <Sparkles className="size-3.5" aria-hidden="true" /> {actions.suggesting ? "Looking…" : "Auto-find"}
          </button>
        </div>
        {doc.zooms.length ? (
          <ul className="space-y-1" data-testid="zoom-list">
            {doc.zooms.map((zoom, index) => {
              const off = playsNone(doc, zoom)
              return (
                <li key={zoom.id}>
                  <button type="button" onClick={() => { player?.pause(); player?.seek(zoom.start); editor.select({ lane: "zoom", id: zoom.id }) }}
                    title={off ? "In a trimmed-off part, so it doesn't play. Drag it back on the timeline, or delete it." : undefined}
                    className={cn("flex h-11 w-full items-center gap-2.5 rounded-lg border border-border bg-foreground/[0.02] px-2.5 text-left text-[12px] outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-9", off && "border-dashed")}
                    data-plays={off ? "false" : undefined}>
                    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--timeline-sky)] text-[11px] font-semibold text-[var(--timeline-ink)] tabular-nums", off && "opacity-45")}>{index + 1}</span>
                    <span className={cn("min-w-0 flex-1 truncate font-medium tabular-nums", off && "text-muted-foreground")}>{zoom.scale}×{off && <span className="ml-1.5 font-normal">· Trimmed</span>}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{clock(zoom.start)}–{clock(zoom.end)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-[11px] leading-4 text-muted-foreground">No zooms yet. Add one at the playhead (Z), or let the editor find the places where the picture changes.</p>
        )}
      </Section>
      <Section id="zoom-motion" title="Motion">
        <SwitchRow label="Motion blur on zooms" checked={doc.style.motionBlur} onChange={(motionBlur) => set({ motionBlur })} />
        <p className="text-[11px] leading-4 text-muted-foreground">Pick a zoom on the timeline to set its depth, easing and target. The 3D camera is under Frame.</p>
      </Section>
    </>
  )
}

/** Clicks (to jump to), click effects, the drawn cursor, and zooms that follow the clicks. */
function CursorPanel({ editor, doc, onNotice, addClick }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void; addClick: () => void }) {
  const player = React.useContext(PlayerContext)
  const cursor = cursorOf(doc.style)
  const clicks = doc.clicks ?? []
  const set = (patch: Partial<CursorStyle>, key?: string) => editor.commit((value) => ({ ...value, style: { ...value.style, cursor: { ...cursorOf(value.style), ...patch } } }), key)
  const live = (patch: Partial<CursorStyle>) => { const base = editor.present ?? doc; editor.preview({ ...base, style: { ...base.style, cursor: { ...cursorOf(base.style), ...patch } } }) }
  const zoomToClicks = () => {
    const found = zoomsForClicks(clicks, doc.zooms, doc.trim)
    if (!found.length) return onNotice(clicks.length ? "Every click already has a zoom." : "Add clicks first: each group of clicks gets a zoom.")
    editor.commit((value) => ({ ...value, zooms: [...value.zooms, ...found].sort((a, b) => a.start - b.start) }))
    onNotice(`Added ${found.length} zoom${found.length === 1 ? "" : "s"} on your clicks. Clicks close together share one.`)
  }
  return (
    <>
      <Section id="clicks" title="Clicks" action={<span className="text-[11px] text-muted-foreground tabular-nums">{clicks.length}</span>}>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={softButton} onClick={addClick} title="Add a click at the playhead (K)"><Plus className="size-3.5" aria-hidden="true" /> Add click</button>
          <button type="button" className={softButton} onClick={zoomToClicks} disabled={!clicks.length} title="Zoom in on each group of clicks"><ZoomIn className="size-3.5" aria-hidden="true" /> Zoom to clicks</button>
        </div>
        {clicks.length ? (
          <ul className="space-y-1" data-testid="click-list">
            {clicks.map((click, index) => (
              <li key={click.id}>
                <button type="button" onClick={() => { player?.pause(); player?.seek(click.start + 0.001); editor.select({ lane: "click", id: click.id }) }}
                  className="flex h-11 w-full items-center gap-2.5 rounded-lg border border-border bg-foreground/[0.02] px-2.5 text-left text-[12px] outline-none transition-colors hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-9">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--sr-click)] text-[11px] font-semibold text-[var(--timeline-ink)] tabular-nums">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">Click</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{clock(click.start)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] leading-4 text-muted-foreground">Move the playhead to where you clicked, press K, then press the spot on the preview. A browser can’t see your mouse while it records, so clicks are placed here.</p>
        )}
      </Section>
      <Section id="click-effect" title="Click effect">
        <Choice<ClickEffect> label="Effect" hideLabel value={cursor.effect} columns={3} onChange={(effect) => set({ effect })} options={CLICK_EFFECTS.map((value) => ({ value, label: EFFECT_LABEL[value] }))} />
        <ColorRow label="Colour" value={cursor.color} onChange={(color) => set({ color })} />
      </Section>
      <Section id="cursor" title="Cursor">
        <Choice<CursorKind> label="Cursor" hideLabel value={cursor.kind} columns={5} onChange={(kind) => set({ kind })} options={CURSOR_KINDS.map((value) => ({ value, label: CURSOR_LABEL[value] }))} />
        {cursor.kind !== "none" && (
          <>
            <SliderRow label="Size" value={cursor.size} min={MIN_CURSOR_SIZE} max={MAX_CURSOR_SIZE} step={0.1} format={(value) => `${value.toFixed(1)}×`} onChange={(size) => live({ size })} onCommit={(size) => set({ size })} />
            <SwitchRow label="Highlight" checked={cursor.highlight} onChange={(highlight) => set({ highlight })} />
          </>
        )}
        <p className="flex gap-1.5 text-[11px] leading-4 text-muted-foreground"><MousePointer2 className="mt-px size-3 shrink-0" aria-hidden="true" />The cursor glides from click to click and presses on each, like a real mouse. If your own cursor shows in the recording too, pick Off and keep the effects and sound.</p>
      </Section>
      <Section id="click-sound" title="Click sound">
        <Choice<ClickSound> label="Sound" hideLabel value={cursor.sound} columns={3} onChange={(sound) => set({ sound })} options={CLICK_SOUNDS.map((value) => ({ value, label: SOUND_LABEL[value] }))} />
        {cursor.sound !== "none" && <SliderRow label="Volume" value={Math.round(cursor.volume * 100)} min={0} max={Math.round(MAX_CLICK_VOLUME * 100)} step={5} format={(value) => `${value}%`} onChange={(value) => live({ volume: value / 100 })} onCommit={(value) => set({ volume: value / 100 })} />}
        <p className="text-[11px] leading-4 text-muted-foreground">Heard on every click, in the preview and the exported video.</p>
      </Section>
    </>
  )
}

/** Music under the video, and the recording's own sound levels. */
function AudioPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const { live, set } = useStyle(editor, doc)
  const style = doc.style
  return (
    <>
      {(doc.sources.screen?.hasAudio || doc.sources.mic) && (
        <Section id="sound" title="Sound">
          {doc.sources.screen?.hasAudio && <SliderRow label="Recording" value={Math.round(style.screenVolume * 100)} min={0} max={200} step={5} format={(value) => `${value}%`} onChange={(value) => live({ screenVolume: value / 100 })} onCommit={(value) => set({ screenVolume: value / 100 })} />}
          {doc.sources.mic && <SliderRow label="Microphone" value={Math.round(style.micVolume * 100)} min={0} max={200} step={5} format={(value) => `${value}%`} onChange={(value) => live({ micVolume: value / 100 })} onCommit={(value) => set({ micVolume: value / 100 })} />}
        </Section>
      )}
      <MusicPanel editor={editor} doc={doc} onNotice={onNotice} />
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
          <p className="text-[11px] leading-4 text-muted-foreground">Drag the box on the preview.</p>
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
    body = <Section title="Cut"><p className="text-[11px] leading-4 text-muted-foreground">This part is left out of the video. Drag its ends on the timeline, or restore it.</p></Section>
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
  } else if (selection.lane === "click") {
    const click = doc.clicks!.find((item) => item.id === selection.id)!
    range = click
    const index = doc.clicks!.indexOf(click)
    const change = (length: number, commit: boolean) => {
      const base = editor.present ?? doc
      const next = { ...base, clicks: (base.clicks ?? []).map((item) => (item.id === click.id ? { ...item, end: Math.min(base.trim.end, item.start + length) } : item)) }
      if (commit) editor.commit(next, "click-length")
      else editor.preview(next)
    }
    title = `Click ${index + 1}`
    body = (
      <>
        <Section title="Where">
          <p className="text-[11px] leading-4 text-muted-foreground">Press the spot on the preview where you clicked. Drag the click on the timeline to change when.</p>
          <p className="font-mono text-[11px] text-muted-foreground tabular-nums" data-testid="click-position">{Math.round(click.x * 100)}% · {Math.round(click.y * 100)}%</p>
        </Section>
        <Section title="Effect">
          <SliderRow label="Length" value={Math.round((click.end - click.start) * 10) / 10} min={MIN_CLICK} max={MAX_CLICK} step={0.1} format={(value) => `${value.toFixed(1)} s`} onChange={(value) => change(value, false)} onCommit={(value) => change(value, true)} />
          <p className="text-[11px] leading-4 text-muted-foreground">The effect ({EFFECT_LABEL[cursorOf(doc.style).effect]}) and the cursor ({CURSOR_LABEL[cursorOf(doc.style).kind]}) are the same for every click. Change them in the Clicks tab.</p>
        </Section>
      </>
    )
  } else {
    const annotation = doc.annotations.find((item) => item.id === selection.id)!
    range = annotation
    title = annotation.kind === "text" ? "Text" : annotation.kind === "arrow" ? "Arrow" : "Image"
    body = <AnnotationEditor editor={editor} doc={doc} annotation={annotation} />
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col @4xl:overflow-y-auto" data-testid="item-editor">
      <div className="sticky top-0 z-10 flex min-h-14 shrink-0 items-center gap-1 border-b border-border bg-background/95 px-2 py-2 backdrop-blur">
        <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" aria-label="Back to settings" title="Back (Esc)" onClick={close}><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
        <h2 className="text-[12px] font-semibold">{title}</h2>
        {range && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{clock(range.start)}–{clock(range.end)}</span>}
        <button type="button" className="ml-auto flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none hover:bg-red-500/10 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-red-400 @4xl:h-7" onClick={remove} title="Delete (Del)">
          <Trash2 className="size-3.5" aria-hidden="true" /> {selection.lane === "cut" ? "Restore" : selection.lane === "camera" ? "Show again" : "Delete"}
        </button>
      </div>
      <div>{body}</div>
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
    case "click": return { ...doc, clicks: (doc.clicks ?? []).filter((item) => item.id !== id) }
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
          <p className="text-[11px] leading-4 text-muted-foreground">Drag its two ends on the preview.</p>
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

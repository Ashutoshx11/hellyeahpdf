"use client"

import * as React from "react"
import { ArrowUpRight, Check, ClipboardCopy, Download, Ellipsis, FilePlus2, FolderOpen, Highlighter, ImagePlus, Keyboard, LoaderCircle, Palette, RectangleHorizontal, Redo2, Save, ScanLine, Smartphone, Sparkles, Square, Type, Undo2, X } from "lucide-react"

import { MenuButton, MenuDivider, MenuItem } from "@/components/media-tools/menu"
import { BarDivider, CanvasArea, CanvasPill, EditorFrame, EditorTopBar, barButton } from "@/components/studio-editor/kit"
import { DESIGN_INTENT_EVENT, readDesignIntent } from "@/lib/design/catalog"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { overlayOpen } from "@/lib/editing/overlay"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addLayer, addShot, createDesign, duplicateLayer, isEmptyDesign, makeArrow, makeHighlight, makeImage, makeRedact, makeShape, makeText, MAX_SHOTS, moveLayer, removeLayer, reorderLayer, replaceShot,
  type DesignDocument, type Layer, type Shot,
} from "../model/document"
import { clipLength } from "../model/motion"
import { PROJECT_EXTENSION, fileStem } from "../model/project"
import { presetById, sizeLabel } from "../model/presets"
import { applyTemplate, templateById, type Template } from "../model/templates"
import { readPicture, useDesignEditor, type SaveState } from "../hooks/use-design-editor"
import { copyStill } from "../lib/export"
import { backgroundIsDark } from "../lib/render"
import { packProject, unpackProject } from "../lib/storage"
import { ExportDialog } from "./export-dialog"
import { CanvasSizeForm } from "./inspector"
import { LeftPanel, type LeftTab } from "./left-panel"
import { RightPanel, type RightTab } from "./right-panel"
import { TemplateGrid } from "./side-panel"
import { Stage, type StageHandle } from "./stage"
import { Dialog, Popover, isTyping, softButton } from "./ui"
import styles from "./design-editor.module.css"

/** Background removal for a screenshot, supplied by the app when this build has an allowed on-device model. */
export type CutoutDialog = React.ComponentType<{ file: Blob; name: string; onDone: (cutout: Blob) => void; onClose: () => void }>

type Picking = { kind: "shots" } | { kind: "replace"; shotId: string } | { kind: "layer" } | { kind: "background" }

const SAVE_TEXT: Record<SaveState, string> = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t save on this device", off: "Not kept after reload" }

function SaveStatus({ state }: { state: SaveState }) {
  return <span className={cn("mr-1 hidden truncate text-[11px] whitespace-nowrap @6xl:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{SAVE_TEXT[state]}</span>
}

const SHORTCUTS: [string, string][] = [
  ["T", "Add text"], ["A", "Add an arrow"], ["R", "Add a rectangle"], ["H", "Add a highlight"], ["B", "Add a blur"], ["I", "Add an image"],
  ["Double-click", "Edit text in place"], ["Arrow keys", "Nudge (Shift: 10 px)"], ["Delete", "Delete the layer"], ["Ctrl D", "Duplicate"],
  ["Ctrl ] / [", "Forward / backward"], ["Ctrl Z", "Undo"], ["Ctrl Shift Z", "Redo"], ["Ctrl V", "Paste a screenshot"], ["Ctrl E", "Export"], ["Esc", "Deselect"], ["Alt while dragging", "Don’t snap"],
]

/** A new text layer that suits the design: a headline first, then smaller lines under it; dark or light by the background. */
function headline(current: DesignDocument) {
  const dark = backgroundIsDark(current)
  const others = current.layers.filter((layer) => layer.type === "text").length
  const text = makeText(current, others ? "Add a line" : "Your headline", { color: dark ? "#ffffff" : "#0b0b0f" })
  if (!others && current.hero === "none") return { ...text, y: Math.round(current.height / 2 - text.size * 0.6) }
  return others ? { ...text, size: Math.round(text.size * 0.5), weight: 500, tracking: 0, y: text.y + Math.round(text.size * 1.6) } : text
}

/** A button on the canvas toolbar that adds something; its label shows when there's room. */
function AddButton({ icon, label, title, shortcut, onClick }: { icon: React.ReactNode; label: string; title: string; shortcut: string; onClick: () => void }) {
  return (
    <button type="button" className={cn(barButton("ghost"), "px-2.5 [&_svg]:size-4 @4xl:[&_svg]:size-3.5")} onClick={onClick} aria-label={label} title={title} aria-keyshortcuts={shortcut}>
      <span aria-hidden="true">{icon}</span><span className="hidden @7xl:inline" aria-hidden="true">{label}</span>
    </button>
  )
}

export function DesignEditorPage({ route, Cutout }: { route: WorkspaceRoute; Cutout?: CutoutDialog }) {
  const editor = useDesignEditor()
  const { doc, commit, select, selection } = editor
  const stage = React.useRef<StageHandle>(null)
  const pictureInput = React.useRef<HTMLInputElement>(null)
  const projectInput = React.useRef<HTMLInputElement>(null)
  const picking = React.useRef<Picking>({ kind: "shots" })
  const [leftTab, setLeftTab] = React.useState<LeftTab>("design")
  const [rightTab, setRightTab] = React.useState<RightTab>("3d")
  const [templates, setTemplates] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const [notice, setNotice] = React.useState<{ text: string; error?: boolean } | null>(null)
  const [exporting, setExporting] = React.useState(false)
  const [shortcuts, setShortcuts] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [time, setTime] = React.useState<number | null>(null)
  const [cutout, setCutout] = React.useState<Shot | null>(null)


  /* --------------------------------------------------------------- motion */

  const motionLength = doc ? clipLength(doc.motion.preset, doc.motion.duration) : 0
  const playing = time !== null && doc?.motion.preset !== "none"
  React.useEffect(() => {
    if (!playing) return
    let frame = 0
    const started = performance.now()
    const tick = (now: number) => {
      setTime(((now - started) / 1000) % Math.max(0.5, motionLength + 0.6))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, motionLength])
  const play = (on: boolean) => setTime(on ? 0 : null)

  /* ---------------------------------------------------------------- files */

  const openProject = React.useCallback(async (file: File) => {
    setBusy(true)
    try {
      const { doc: opened, blobs } = await unpackProject(file)
      await editor.start(opened, blobs)
      setNotice({ text: `Opened “${opened.name}”.` })
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      setBusy(false)
    }
  }, [editor])

  /** Adds images: as screenshots while there's room in the hero, otherwise as image layers. */
  const addFiles = React.useCallback(async (files: File[], mode: Picking = { kind: "shots" }) => {
    const project = files.find((file) => file.name.toLowerCase().endsWith(PROJECT_EXTENSION))
    if (project) { await openProject(project); return }
    const images = files.filter((file) => file.type.startsWith("image/"))
    if (!images.length) { setNotice({ text: files.length ? `“${files[0].name}” isn’t an image or a ${PROJECT_EXTENSION} project.` : "Nothing to add.", error: true }); return }
    for (const file of images) {
      try {
        const picture = await readPicture(file)
        await editor.addPicture(picture.id, picture.blob)
        if (mode.kind === "replace") {
          commit((current) => replaceShot(current, mode.shotId, picture.id, picture.info))
        } else if (mode.kind === "background") {
          commit((current) => ({ ...current, background: { kind: "image", assetId: picture.id, blur: 0 }, assets: { ...current.assets, [picture.id]: picture.info } }))
        } else {
          commit((current) => {
            if (mode.kind === "shots" && (current.hero !== "code" || current.shots.length === 0) && current.shots.length < MAX_SHOTS) return addShot(current, picture.id, picture.info)
            const layer = makeImage(current, picture.id, picture.info, picture.info.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 40) || "Image")
            select(layer.id)
            return addLayer({ ...current, assets: { ...current.assets, [picture.id]: picture.info } }, layer)
          })
        }
        if (mode.kind === "shots") setLeftTab("design")
      } catch (error) {
        setNotice({ text: error instanceof Error ? error.message : String(error), error: true })
      }
    }
  }, [commit, editor, openProject, select])

  const choose = React.useCallback((mode: Picking) => {
    picking.current = mode
    const input = pictureInput.current
    if (!input) return
    input.multiple = mode.kind === "shots"
    input.click()
  }, [])

  // Paste a screenshot from the clipboard anywhere in the editor.
  React.useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isTyping(event.target)) return
      const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"))
      if (!files.length) return
      event.preventDefault()
      void addFiles(files.map((file, index) => (file.name ? file : new File([file], `pasted-${index + 1}.png`, { type: file.type }))))
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [addFiles])

  /* ------------------------------------------------------- links (#hash) */

  const applyTemplateById = React.useCallback((template: Template) => {
    commit((current) => applyTemplate(current, template))
    select(template.hero === "none" ? null : "hero")
    setLeftTab("design")
    setTemplates(false)
  }, [commit, select])

  /** Starts over with a blank design and no undo history, after asking when the open design has something on it. */
  const newDesign = React.useCallback(() => {
    if (doc && !isEmptyDesign(doc) && !window.confirm("Start a new design? The open one is replaced (save it as a project file first to keep it).")) return
    void editor.start(createDesign())
    setNotice(null)
    setTime(null)
  }, [doc, editor])

  React.useEffect(() => {
    if (!editor.ready) return
    const follow = () => {
      const intent = readDesignIntent(window.location.hash)
      if (!intent) return
      if (intent.kind === "new") newDesign()
      else { const template = templateById(intent.id); if (template) applyTemplateById(template) }
      history.replaceState(null, "", window.location.pathname + window.location.search)
    }
    follow()
    window.addEventListener("hashchange", follow)
    window.addEventListener(DESIGN_INTENT_EVENT, follow)
    return () => { window.removeEventListener("hashchange", follow); window.removeEventListener(DESIGN_INTENT_EVENT, follow) }
  }, [editor.ready, applyTemplateById, newDesign])

  /* --------------------------------------------------------------- layers */

  const add = React.useCallback((make: (current: DesignDocument) => Layer, edit = false) => {
    if (!doc) return
    const layer = make(doc)
    commit((current) => addLayer(current, layer))
    select(layer.id)
    if (edit) window.setTimeout(() => stage.current?.editText(layer.id), 50)
  }, [commit, doc, select])

  const addText = React.useCallback(() => {
    if (!doc) return
    const text = headline(doc)
    // The first headline over a centred screenshot moves it down a little, so the two don't overlap.
    const room = doc.hero !== "none" && !doc.layers.some((layer) => layer.type === "text") && doc.look.offsetY === 0 && doc.look.scale === 100
    commit((current) => { const next = addLayer(current, text); return room ? { ...next, look: { ...next.look, offsetY: 7, scale: 84 } } : next })
    select(text.id)
    window.setTimeout(() => stage.current?.editText(text.id), 50)
  }, [commit, doc, select])
  const addArrow = React.useCallback(() => add(makeArrow), [add])
  const addRect = React.useCallback(() => add((current) => makeShape(current, "rect")), [add])
  const addHighlight = React.useCallback(() => add(makeHighlight), [add])
  const addBlur = React.useCallback(() => add((current) => makeRedact(current, "blur")), [add])

  /* ------------------------------------------------------------- projects */

  /** Templates → Start blank: a blank design as one undo step, so Undo brings the old one back. */
  const startBlank = () => {
    commit(createDesign())
    select(null)
    setTemplates(false)
    setTime(null)
    setNotice({ text: "Started a blank design. Undo brings the old one back." })
  }

  async function saveProject() {
    if (!doc) return
    setBusy(true)
    try {
      const blob = await packProject(doc, editor.pictures)
      downloadPdfArtifact(new File([blob], `${fileStem(doc.name)}${PROJECT_EXTENSION}`, { type: "application/zip" }), `${fileStem(doc.name)}${PROJECT_EXTENSION}`)
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  /* ------------------------------------------------------------- keyboard */

  const selectedLayer = doc && selection && selection !== "hero" ? doc.layers.find((layer) => layer.id === selection) : undefined
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (exporting || shortcuts || cutout || !doc) return
      // Not behind Templates, Canvas size or any other dialog, popover or menu.
      if (isTyping(event.target) || overlayOpen(event.target)) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (mod && key === "z") { event.preventDefault(); if (event.shiftKey) editor.redo(); else editor.undo(); return }
      if (mod && key === "y") { event.preventDefault(); editor.redo(); return }
      if (mod && key === "e") { event.preventDefault(); setExporting(true); return }
      if (mod && key === "s") { event.preventDefault(); void saveProject(); return }
      if (selectedLayer && mod && key === "d") { event.preventDefault(); commit((current) => { const made = duplicateLayer(current, selectedLayer.id); if (made.id) select(made.id); return made.doc }); return }
      if (selectedLayer && mod && (event.key === "]" || event.key === "[")) { event.preventDefault(); commit((current) => reorderLayer(current, selectedLayer.id, event.key === "]" ? (event.shiftKey ? "front" : "forward") : (event.shiftKey ? "back" : "backward"))); return }
      if (mod || event.altKey) return
      if (event.key === "Escape") { select(null); return }
      if (selectedLayer && (event.key === "Delete" || event.key === "Backspace")) { event.preventDefault(); commit((current) => removeLayer(current, selectedLayer.id)); select(null); return }
      if (selectedLayer && !selectedLayer.locked && event.key.startsWith("Arrow")) {
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
        commit((current) => ({ ...current, layers: current.layers.map((layer) => (layer.id === selectedLayer.id ? moveLayer(layer, dx, dy) : layer)) }), `nudge-${selectedLayer.id}`)
        return
      }
      if (selectedLayer?.type === "text" && event.key === "Enter") { event.preventDefault(); stage.current?.editText(selectedLayer.id); return }
      if (event.key === "?") { setShortcuts(true); return }
      const actions: Record<string, () => void> = { t: addText, a: addArrow, r: addRect, h: addHighlight, b: addBlur, i: () => choose({ kind: "layer" }) }
      if (actions[key] && !event.shiftKey) { event.preventDefault(); actions[key]() }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  // Selecting a layer (on the canvas or with a toolbar button) opens its settings under Layers.
  const [seenSelection, setSeenSelection] = React.useState(selection)
  if (selection !== seenSelection) {
    setSeenSelection(selection)
    if (selection && selection !== "hero") setLeftTab("layers")
  }

  const shownNotice = notice ?? (editor.restoreError ? { text: editor.restoreError, error: true } : null)

  if (!doc) return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>

  const chooseLayerImage = () => choose({ kind: "layer" })
  const preset = presetById(doc.preset)
  const sizeName = preset ? (preset.short ?? preset.label) : "Custom size"

  async function copy() {
    if (!doc) return
    try {
      await copyStill(doc, editor.resources, 1)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    }
  }

  const iconOnly = "[&_svg]:size-4 @4xl:[&_svg]:size-3.5"
  const topBar = (
    <EditorTopBar icon={Palette} title={route.title}
      subtitle={<span title={`${doc.name} · ${sizeLabel(doc)}`} data-testid="document-summary">{doc.name} · {sizeLabel(doc)}</span>}
      start={
        <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={() => setTemplates(true)} aria-haspopup="dialog" aria-label="Templates" data-testid="open-templates">
          <Sparkles aria-hidden="true" /> <span className="hidden @md:inline">Templates</span>
        </button>
      }
      center={
        <>
          <Popover label="Canvas size" triggerLabel={`Canvas size: ${sizeName}, ${sizeLabel(doc)}`} triggerClassName={cn(barButton("ghost"), iconOnly, "max-w-[180px]")} testId="canvas-size-button"
            trigger={<><RectangleHorizontal aria-hidden="true" /><span className="truncate">{sizeName}</span></>}>
            {(close) => <CanvasSizeForm doc={doc} commit={commit} onPicked={close} />}
          </Popover>
          <BarDivider />
          <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 aria-hidden="true" /></button>
          <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 aria-hidden="true" /></button>
          <BarDivider />
          <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={() => void copy()} aria-label="Copy" title="Copy a PNG to the clipboard" data-testid="copy-design">
            {copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />}<span className="hidden @6xl:inline">{copied ? "Copied" : "Copy"}</span>
          </button>
        </>
      }
      end={
        <>
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-0.5 @4xl:flex" role="toolbar" aria-label="Project">
            <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={() => projectInput.current?.click()} disabled={busy} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen aria-hidden="true" /></button>
            <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={() => void saveProject()} disabled={busy} title={`Save as a project file (${PROJECT_EXTENSION}) with its pictures (Ctrl S)`} aria-label="Save project"><Save aria-hidden="true" /></button>
            <button type="button" className={cn(barButton("ghost"), iconOnly)} onClick={() => setShortcuts(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-haspopup="dialog"><Keyboard aria-hidden="true" /></button>
          </span>
          <MenuButton className="@4xl:hidden" buttonClassName={cn(barButton("ghost"), iconOnly)} label="More" menuLabel="Project" align="end" icon={<Ellipsis aria-hidden="true" />} testId="more-menu">
            {(close) => (
              <>
                <MenuItem icon={<FilePlus2 />} label="New design" onSelect={() => { close(); newDesign() }} />
                <MenuItem icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={busy} onSelect={() => { close(); projectInput.current?.click() }} />
                <MenuItem icon={<Save />} label="Save as a project file" hint={PROJECT_EXTENSION} disabled={busy} onSelect={() => { close(); void saveProject() }} />
                <MenuDivider />
                <MenuItem icon={<Keyboard />} label="Keyboard shortcuts" hint="?" onSelect={() => { close(); setShortcuts(true) }} />
              </>
            )}
          </MenuButton>
          <button type="button" className={cn(barButton("primary"), iconOnly, "ml-1")} onClick={() => { setTime(null); setExporting(true) }} aria-haspopup="dialog" data-testid="open-export"><Download aria-hidden="true" /> Export</button>
        </>
      }
    />
  )

  const toolbar = (
    <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-border bg-card/80 p-1 shadow-sm backdrop-blur" role="toolbar" aria-label="Add to the design">
      <AddButton icon={<Type />} label="Text" title="Add text (T)" shortcut="T" onClick={addText} />
      <AddButton icon={<ImagePlus />} label="Image" title="Add an image layer (I)" shortcut="I" onClick={chooseLayerImage} />
      <AddButton icon={<ArrowUpRight />} label="Arrow" title="Add an arrow (A)" shortcut="A" onClick={addArrow} />
      <AddButton icon={<Square />} label="Shape" title="Add a rectangle (R)" shortcut="R" onClick={addRect} />
      <AddButton icon={<Highlighter />} label="Highlight" title="Add a highlight (H)" shortcut="H" onClick={addHighlight} />
      <AddButton icon={<ScanLine />} label="Blur" title="Blur or pixelate a part (B)" shortcut="B" onClick={addBlur} />
    </div>
  )

  const appStore = templateById("app-store")

  return (
    <div
      className={cn(styles.root, "h-full min-h-0")}
      style={{ "--de-ratio": doc.width / doc.height } as React.CSSProperties}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => { const files = [...event.dataTransfer.files]; if (!files.length) return; event.preventDefault(); void addFiles(files) }}
      data-testid="design-editor"
    >
      <input ref={pictureInput} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label="Choose images" data-testid="picture-input"
        onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void addFiles(files, picking.current) }} />
      <input ref={projectInput} type="file" accept={`${PROJECT_EXTENSION},application/zip`} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />

      <EditorFrame
        topBar={topBar}
        layoutId="design-editor" leftLabel="Design settings" rightLabel="3D and motion"
        left={
          <LeftPanel editor={editor} doc={doc} tab={leftTab} onTab={setLeftTab}
            onAddShot={() => choose({ kind: "shots" })} onReplaceShot={(shotId) => choose({ kind: "replace", shotId })} onBackgroundImage={() => choose({ kind: "background" })}
            onCutout={Cutout ? (shot) => setCutout(shot) : undefined} />
        }
        right={<RightPanel editor={editor} doc={doc} tab={rightTab} onTab={setRightTab} playing={playing} onPlay={play} />}
      >
        {/* Stacked, the canvas is as tall as the design needs at this width (up to 72% of the screen). */}
        <CanvasArea label="Canvas" cardClassName="items-stretch" className="h-[min(72svh,calc((100cqw_-_26px)/var(--de-ratio)_+_184px))] flex-none @4xl:h-auto @4xl:flex-1"
          pill={appStore && <CanvasPill icon={Smartphone} badge="NEW" onClick={() => applyTemplateById(appStore)}>Create App Store screenshots</CanvasPill>}
          footer={toolbar}>
          <Stage ref={stage} editor={editor} doc={doc} time={playing ? time : null} onFiles={(files) => void addFiles(files)} onChoose={() => choose({ kind: "shots" })}
            onStartText={() => {
              const next: DesignDocument = { ...doc, hero: "none", background: doc.background.kind === "wallpaper" ? { kind: "gradient", id: "ink" } : doc.background }
              const text = headline(next)
              commit(addLayer(next, text))
              select(text.id)
              window.setTimeout(() => stage.current?.editText(text.id), 50)
            }}
            onStartCode={() => { commit((current) => ({ ...current, hero: "code", background: { kind: "gradient", id: "night" }, look: { ...current.look, padding: 12, radius: 2.4 } })); select("hero"); setLeftTab("design") }} />
          {shownNotice && (
            <div className={cn("absolute inset-x-3 top-3 z-10 mx-auto flex max-w-lg items-center gap-2 rounded-xl border px-3 py-2 text-[12px] shadow-lg backdrop-blur-md", shownNotice.error ? "border-destructive/30 bg-background/90 text-destructive" : "border-border bg-popover/90 text-popover-foreground")} role={shownNotice.error ? "alert" : "status"} data-testid="editor-notice">
              <span className="min-w-0 flex-1">{shownNotice.text}</span>
              <button type="button" aria-label="Dismiss" className="-my-2 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:-my-1 @4xl:size-7" onClick={() => { setNotice(null); editor.dismissRestoreError() }}><X className="size-3" aria-hidden="true" /></button>
            </div>
          )}
        </CanvasArea>
      </EditorFrame>

      {templates && (
        <Dialog title="Templates" icon={<Sparkles />} closeLabel="Close templates" width="max-w-4xl" onClose={() => setTemplates(false)} testId="templates-dialog">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-muted-foreground">Each template keeps your screenshots and sets the size, background, layout and text. Start blank clears everything. Undo brings your design back either way.</p>
            <button type="button" className={softButton} onClick={startBlank} data-testid="start-blank"><FilePlus2 className="size-3.5" aria-hidden="true" /> Start blank</button>
          </div>
          <TemplateGrid editor={editor} doc={doc} onTemplate={applyTemplateById} />
        </Dialog>
      )}
      {exporting && <ExportDialog doc={doc} resources={editor.resources} onClose={() => setExporting(false)} onNotice={(text) => setNotice({ text })} />}
      {shortcuts && (
        <Dialog title="Keyboard shortcuts" icon={<Keyboard />} closeLabel="Close keyboard shortcuts" onClose={() => setShortcuts(false)}>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[12px]">
            {SHORTCUTS.map(([keys, what]) => (
              <React.Fragment key={keys}>
                <dt><kbd className="rounded-md border border-border bg-foreground/[0.04] px-1.5 py-0.5 font-mono text-[11px]">{keys}</kbd></dt>
                <dd className="text-muted-foreground">{what}</dd>
              </React.Fragment>
            ))}
          </dl>
        </Dialog>
      )}
      {cutout && Cutout && editor.pictures.get(cutout.assetId) && (
        <Cutout file={editor.pictures.get(cutout.assetId)!} name={doc.assets[cutout.assetId]?.name ?? "screenshot"} onClose={() => setCutout(null)}
          onDone={(blob) => {
            const shotId = cutout.id
            setCutout(null)
            void (async () => {
              const picture = await readPicture(new File([blob], `${(doc.assets[cutout.assetId]?.name ?? "image").replace(/\.[a-z0-9]+$/i, "")}-cutout.png`, { type: blob.type || "image/png" }))
              await editor.addPicture(picture.id, picture.blob)
              commit((current) => ({ ...replaceShot(current, shotId, picture.id, picture.info), look: { ...current.look, frame: "card", shadow: 0 } }))
              setNotice({ text: "Background removed. The frame and shadow are off so the cut-out stands alone; undo brings the original back." })
            })().catch((error) => setNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
          }} />
      )}
    </div>
  )
}

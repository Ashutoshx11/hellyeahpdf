"use client"

import * as React from "react"
import { ArrowUpRight, Download, Ellipsis, FilePlus2, FolderOpen, Highlighter, ImagePlus, Keyboard, LoaderCircle, Redo2, Save, ScanLine, Square, Type, Undo2, X } from "lucide-react"

import { MenuButton, MenuDivider, MenuItem } from "@/components/media-tools/menu"
import { ActionButton } from "@/components/ui/action-button"
import { DESIGN_INTENT_EVENT, readDesignIntent } from "@/lib/design/catalog"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addLayer, addShot, createDesign, duplicateLayer, makeArrow, makeHighlight, makeImage, makeRedact, makeShape, makeText, MAX_SHOTS, moveLayer, removeLayer, reorderLayer, replaceShot,
  type DesignDocument, type Layer, type Shot,
} from "../model/document"
import { clipLength } from "../model/motion"
import { PROJECT_EXTENSION, fileStem } from "../model/project"
import { sizeLabel } from "../model/presets"
import { applyTemplate, templateById, type Template } from "../model/templates"
import { readPicture, useDesignEditor, type SaveState } from "../hooks/use-design-editor"
import { backgroundIsDark } from "../lib/render"
import { packProject, unpackProject } from "../lib/storage"
import { ExportDialog } from "./export-dialog"
import { Inspector, type InspectorTab } from "./inspector"
import { SidePanel, type SideTab } from "./side-panel"
import { Stage, type StageHandle } from "./stage"
import { Dialog, divider, isTyping, toolButton } from "./ui"
import styles from "./design-editor.module.css"

/** Background removal for a screenshot, supplied by the app when this build has an allowed on-device model. */
export type CutoutDialog = React.ComponentType<{ file: Blob; name: string; onDone: (cutout: Blob) => void; onClose: () => void }>

type Picking = { kind: "shots" } | { kind: "replace"; shotId: string } | { kind: "layer" } | { kind: "background" }

const SAVE_TEXT: Record<SaveState, string> = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t save on this device", off: "Not kept after reload" }

function SaveStatus({ state }: { state: SaveState }) {
  return <span className={cn("hidden truncate text-[11px] whitespace-nowrap @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{SAVE_TEXT[state]}</span>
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

/** A toolbar button that adds something; its label shows when there's room. */
function AddButton({ icon, label, title, shortcut, onClick }: { icon: React.ReactNode; label: string; title: string; shortcut: string; onClick: () => void }) {
  return (
    <button type="button" className={cn(toolButton, "[&_svg]:size-3.5")} onClick={onClick} aria-label={label} title={title} aria-keyshortcuts={shortcut}>
      <span aria-hidden="true">{icon}</span><span className="hidden @lg:inline @4xl:hidden @7xl:inline" aria-hidden="true">{label}</span>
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
  const [inspectorTab, setInspectorTab] = React.useState<InspectorTab>("content")
  const [sideTab, setSideTab] = React.useState<SideTab>("templates")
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
        if (mode.kind === "shots") setInspectorTab("content")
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
    setInspectorTab("content")
  }, [commit, select])

  React.useEffect(() => {
    if (!editor.ready) return
    const follow = () => {
      const intent = readDesignIntent(window.location.hash)
      if (!intent) return
      if (intent.kind === "new") void editor.start(createDesign())
      else { const template = templateById(intent.id); if (template) applyTemplateById(template) }
      history.replaceState(null, "", window.location.pathname + window.location.search)
    }
    follow()
    window.addEventListener("hashchange", follow)
    window.addEventListener(DESIGN_INTENT_EVENT, follow)
    return () => { window.removeEventListener("hashchange", follow); window.removeEventListener(DESIGN_INTENT_EVENT, follow) }
  }, [editor.ready, editor, applyTemplateById])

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

  const newDesign = () => { void editor.start(createDesign()); setNotice(null); setTime(null) }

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
      if (isTyping(event.target)) return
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

  const shownNotice = notice ?? (editor.restoreError ? { text: editor.restoreError, error: true } : null)

  if (!doc) return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>

  const chooseLayerImage = () => choose({ kind: "layer" })

  return (
    <div
      className={cn(styles.root, "@container flex h-full min-h-0 flex-col overflow-x-hidden overflow-y-auto @4xl:overflow-hidden")}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => { const files = [...event.dataTransfer.files]; if (!files.length) return; event.preventDefault(); void addFiles(files) }}
      data-testid="design-editor"
    >
      <input ref={pictureInput} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label="Choose images" data-testid="picture-input"
        onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void addFiles(files, picking.current) }} />
      <input ref={projectInput} type="file" accept={`${PROJECT_EXTENSION},application/zip`} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />

      {/* One header row side by side; stacked, the tools go on a second row and New, Open and Keyboard shortcuts into
          the More menu. The app's floating buttons sit over the top right corner, so the first row keeps clear of them. */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-1.5 @4xl:flex-nowrap">
        <div className="flex min-w-0 flex-1 items-baseline gap-2 @4xl:max-w-fit">
          <h1 className="shrink-0 text-[13px] font-semibold tracking-tight">{route.title}</h1>
          <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" title={`${doc.name} · ${sizeLabel(doc)}`} data-testid="document-summary">{doc.name} · {sizeLabel(doc)}</span>
        </div>
        <span className="order-2 h-0 basis-full @4xl:hidden" aria-hidden="true" />
        <div className="order-3 -ml-2 flex min-w-0 items-center gap-0.5 @4xl:order-none @4xl:ml-0" role="toolbar" aria-label="Add to the design">
          <AddButton icon={<Type />} label="Text" title="Add text (T)" shortcut="T" onClick={addText} />
          <AddButton icon={<ImagePlus />} label="Image" title="Add an image layer (I)" shortcut="I" onClick={chooseLayerImage} />
          <AddButton icon={<ArrowUpRight />} label="Arrow" title="Add an arrow (A)" shortcut="A" onClick={addArrow} />
          <AddButton icon={<Square />} label="Shape" title="Add a rectangle (R)" shortcut="R" onClick={addRect} />
          <AddButton icon={<Highlighter />} label="Highlight" title="Add a highlight (H)" shortcut="H" onClick={addHighlight} />
          <AddButton icon={<ScanLine />} label="Blur" title="Blur or pixelate a part (B)" shortcut="B" onClick={addBlur} />
          {divider}
          <button type="button" className={toolButton} onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        </div>
        <span className="order-1 ml-auto hidden shrink-0 items-center gap-1 @4xl:order-none @4xl:flex">
          <SaveStatus state={editor.saveState} />
        </span>
        {/* Stacked, the project's buttons share the first row with the title (clear of the app's floating buttons),
            so the tools get the whole second row. */}
        <span className="order-1 -mr-2 ml-auto flex shrink-0 items-center gap-0.5 md:mr-[180px] @4xl:order-none @4xl:ml-0" role="toolbar" aria-label="Project">
          <span className="hidden items-center gap-0.5 @4xl:flex">
            <button type="button" className={toolButton} onClick={() => setShortcuts(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-haspopup="dialog"><Keyboard className="size-3.5" aria-hidden="true" /></button>
            {divider}
            <button type="button" className={toolButton} onClick={newDesign} title="New design (start over)" aria-label="New design"><FilePlus2 className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={toolButton} onClick={() => projectInput.current?.click()} disabled={busy} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /></button>
          </span>
          <MenuButton className="@4xl:hidden" buttonClassName={toolButton} label="More" menuLabel="Project" align="end" icon={<Ellipsis className="size-4" aria-hidden="true" />} testId="more-menu">
            {(close) => (
              <>
                <MenuItem icon={<FilePlus2 />} label="New design" onSelect={() => { close(); newDesign() }} />
                <MenuItem icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={busy} onSelect={() => { close(); projectInput.current?.click() }} />
                <MenuDivider />
                <MenuItem icon={<Keyboard />} label="Keyboard shortcuts" hint="?" onSelect={() => { close(); setShortcuts(true) }} />
              </>
            )}
          </MenuButton>
          <button type="button" className={toolButton} onClick={() => void saveProject()} disabled={busy} title={`Save as a project file (${PROJECT_EXTENSION}) with its pictures (Ctrl S)`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /></button>
          <ActionButton size="sm" className="ml-1.5" contentClassName="h-11 @4xl:h-8" onClick={() => { setTime(null); setExporting(true) }} aria-haspopup="dialog" data-testid="open-export"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
        </span>
      </header>

      {shownNotice && (
        <div className={cn("flex shrink-0 items-center gap-2 border-b px-4 py-2 text-[12px]", shownNotice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={shownNotice.error ? "alert" : "status"} data-testid="editor-notice">
          <span className="min-w-0 flex-1">{shownNotice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:-my-1 @4xl:size-6" onClick={() => { setNotice(null); editor.dismissRestoreError() }}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}

      <div className="grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[200px_minmax(0,1fr)_272px] @6xl:grid-cols-[232px_minmax(0,1fr)_296px] @7xl:grid-cols-[264px_minmax(0,1fr)_312px]">
        <aside className="order-3 max-h-[440px] min-h-0 overflow-hidden border-t border-border @4xl:order-none @4xl:max-h-none @4xl:border-t-0 @4xl:border-r" aria-label="Templates and layers">
          <SidePanel editor={editor} doc={doc} tab={sideTab} onTab={setSideTab} onTemplate={applyTemplateById} />
        </aside>
        {/* Stacked, the stage is as tall as the design needs at this width (up to 62% of the screen). */}
        <div style={{ "--de-ratio": doc.width / doc.height } as React.CSSProperties} className="order-1 flex h-[min(62svh,calc((100cqw_-_16px)/var(--de-ratio)_+_48px))] min-h-[240px] min-w-0 flex-col @4xl:order-none @4xl:h-auto @4xl:min-h-0">
          <Stage ref={stage} editor={editor} doc={doc} time={playing ? time : null} onFiles={(files) => void addFiles(files)} onChoose={() => choose({ kind: "shots" })}
            onStartText={() => {
              const next: DesignDocument = { ...doc, hero: "none", background: doc.background.kind === "wallpaper" ? { kind: "gradient", id: "ink" } : doc.background }
              const text = headline(next)
              commit(addLayer(next, text))
              select(text.id)
              window.setTimeout(() => stage.current?.editText(text.id), 50)
            }}
            onStartCode={() => { commit((current) => ({ ...current, hero: "code", background: { kind: "gradient", id: "night" }, look: { ...current.look, padding: 12, radius: 2.4 } })); select("hero"); setInspectorTab("content") }} />
        </div>
        <aside className="order-2 flex min-h-0 flex-col border-t border-border bg-card/40 @4xl:order-none @4xl:overflow-hidden @4xl:border-t-0 @4xl:border-l" aria-label="Properties">
          <Inspector editor={editor} doc={doc} tab={inspectorTab} onTab={setInspectorTab} playing={playing} onPlay={play}
            onAddShot={() => choose({ kind: "shots" })} onReplaceShot={(shotId) => choose({ kind: "replace", shotId })} onBackgroundImage={() => choose({ kind: "background" })}
            onCutout={Cutout ? (shot) => setCutout(shot) : undefined} />
        </aside>
      </div>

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

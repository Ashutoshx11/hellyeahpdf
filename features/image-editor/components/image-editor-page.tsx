"use client"

import * as React from "react"
import { Circle, Crop, Download, Ellipsis, FilePlus2, FolderOpen, Frame, ImageIcon, LoaderCircle, Minus, PaintbrushVertical, Redo2, Save, Square, Type, Undo2, X } from "lucide-react"

import { BarDivider, barButton, CanvasArea, EditorFrame, EditorTopBar, Panel } from "@/components/studio-editor/kit"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addAsset,
  addLayer,
  createDocument,
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  fitScale,
  newId,
  type EditorDocument,
  type ShapeKind,
} from "../model/document"
import { cropCanvas, layersBounds } from "../model/crop"
import { PROJECT_EXTENSION, fileStem } from "../model/project"
import { IMAGE_ACCEPT, imageType, measureImage } from "../lib/assets"
import { packProject, unpackProject } from "../lib/project-file"
import { useEditor, type Editor, type SaveState } from "../hooks/use-editor"
import { EditorCanvas } from "./editor-canvas"
import { ExportPanel } from "./export-panel"
import { LayersPanel } from "./layers-panel"
import { PropertiesPanel } from "./properties-panel"
import { StartScreen } from "./start-screen"

const PROJECT_ACCEPT = `${PROJECT_EXTENSION},application/zip`

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/** Reads image files into the design: each becomes a stored image and a new layer. */
async function readImages(files: File[]) {
  const read: { id: string; blob: Blob; name: string; type: string; width: number; height: number }[] = []
  const failed: string[] = []
  for (const file of files) {
    const type = imageType(file)
    if (!type) { failed.push(`${file.name}: not a PNG, JPG, WebP, GIF, BMP or AVIF image`); continue }
    try {
      const blob = file.type === type ? file : new Blob([file], { type })
      const size = await measureImage(blob)
      read.push({ id: newId("img"), blob, name: file.name, type, ...size })
    } catch (caught) {
      failed.push(`${file.name}: ${caught instanceof Error ? caught.message : "couldn’t be opened"}`)
    }
  }
  return { read, failed }
}

export function ImageEditorPage({ route }: { route: WorkspaceRoute }) {
  const editor = useEditor()
  const [notice, setNotice] = React.useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const projectInput = React.useRef<HTMLInputElement>(null)

  async function openProject(file: File) {
    setBusy(true)
    setNotice(null)
    try {
      const { doc, blobs } = await unpackProject(file)
      editor.start(doc, blobs)
      setNotice({ text: `Opened “${file.name}”.` })
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "That project couldn’t be opened.", error: true })
    } finally {
      setBusy(false)
    }
  }

  /** A new design the size of an image, with the image filling it. */
  async function startFromImage(file: File) {
    setBusy(true)
    setNotice(null)
    const { read, failed } = await readImages([file])
    setBusy(false)
    const image = read[0]
    if (!image) return setNotice({ text: failed[0] ?? "That image couldn’t be opened.", error: true })
    // A picture bigger than a browser can draw is scaled down to fit, so the design can still be exported.
    const fit = fitScale(image.width, image.height)
    let doc = createDocument(image.width * fit, image.height * fit, { name: fileStem(image.name.replace(/\.[a-z0-9]+$/i, "")), background: { kind: "transparent" } })
    doc = addAsset(doc, image.id, { name: image.name, type: image.type, width: image.width, height: image.height })
    const layer = createImageLayer(doc, image.id, doc.assets[image.id], { fill: true })
    editor.start(addLayer(doc, layer), new Map([[image.id, image.blob]]), layer.id)
    if (fit < 1) setNotice({ text: `“${image.name}” is ${image.width.toLocaleString("en")} × ${image.height.toLocaleString("en")}, more than browsers can draw, so the design is ${doc.width.toLocaleString("en")} × ${doc.height.toLocaleString("en")} with the image scaled to fit.` })
  }

  const projectPicker = <input ref={projectInput} type="file" accept={PROJECT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />

  if (editor.phase === "loading") {
    return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>
  }

  if (editor.phase === "start" || !editor.doc) {
    return (
      <>
        {projectPicker}
        <StartScreen
          route={route}
          busy={busy}
          notice={notice}
          canResume={editor.hasDesign}
          onResume={editor.resume}
          onCreate={(doc) => { setNotice(null); editor.start(doc) }}
          onImage={(file) => void startFromImage(file)}
          onOpenProject={() => projectInput.current?.click()}
        />
      </>
    )
  }

  return (
    <>
      {projectPicker}
      <Workspace editor={editor} doc={editor.doc} notice={notice} setNotice={setNotice} busy={busy} onOpenProject={() => projectInput.current?.click()} onDropProject={(file) => void openProject(file)} />
    </>
  )
}

function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t autosave", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return <span className={cn("hidden shrink-0 truncate before:mr-1.5 before:content-['·'] @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
}

function Workspace({ editor, doc, notice, setNotice, busy, onOpenProject, onDropProject }: {
  editor: Editor
  doc: EditorDocument
  notice: { text: string; error?: boolean } | null
  setNotice: (notice: { text: string; error?: boolean } | null) => void
  busy: boolean
  onOpenProject: () => void
  onDropProject: (file: File) => void
}) {
  const imageInput = React.useRef<HTMLInputElement>(null)
  const textRef = React.useRef<HTMLTextAreaElement>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const exportRef = React.useRef<HTMLDivElement>(null)
  const { undo, redo } = editor

  // Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y) anywhere in the editor, except while typing, where the text field's
  // own undo applies. Ctrl+K and Ctrl+B are left to the app.
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undo() }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo() }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [undo, redo])

  // Close the export popover on an outside click.
  React.useEffect(() => {
    if (!exportOpen) return
    const onDown = (event: PointerEvent) => { if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false) }
    window.addEventListener("pointerdown", onDown)
    return () => window.removeEventListener("pointerdown", onDown)
  }, [exportOpen])

  async function addImages(files: File[]) {
    setNotice(null)
    const { read, failed } = await readImages(files)
    if (read.length) {
      // Layers are made against the design as shown (for names and placement), then added to the latest one.
      let shown = doc
      const added = read.map((image) => {
        const info = { name: image.name, type: image.type, width: image.width, height: image.height }
        shown = addAsset(shown, image.id, info)
        const layer = createImageLayer(shown, image.id, info)
        shown = addLayer(shown, layer)
        editor.assets.put(image.id, image.blob)
        return { id: image.id, info, layer }
      })
      editor.commit((current) => added.reduce((next, item) => addLayer(addAsset(next, item.id, item.info), item.layer), current))
      editor.select(added[added.length - 1].layer.id)
    }
    if (failed.length) setNotice({ text: `Couldn’t add ${failed.join("; ")}.`, error: true })
  }

  function addText() {
    const layer = createTextLayer(doc)
    editor.commit((current) => addLayer(current, layer))
    editor.select(layer.id)
  }

  function addShape(shape: ShapeKind) {
    const layer = createShapeLayer(doc, shape)
    editor.commit((current) => addLayer(current, layer))
    editor.select(layer.id)
  }

  /** The canvas cut to the selected layer's bounds, or fitted around every visible layer. */
  function fitCanvas(ids?: string[]) {
    editor.endCrop()
    editor.commit((current) => {
      const rect = layersBounds(current, ids)
      return rect ? cropCanvas(current, rect) : current
    })
  }
  const hasVisible = doc.layers.some((layer) => layer.visible)

  async function saveProject() {
    setSaving(true)
    try {
      const blob = await packProject(doc, editor.assets.blobs())
      downloadPdfArtifact(blob, `${fileStem(doc.name)}${PROJECT_EXTENSION}`)
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "The project couldn’t be saved.", error: true })
    } finally {
      setSaving(false)
    }
  }

  const editText = () => window.setTimeout(() => { textRef.current?.focus(); textRef.current?.select() }, 0)
  const addButton = cn(barButton("ghost"), "px-2.5")
  const short = "hidden @7xl:inline"

  const topBar = (
    <EditorTopBar icon={PaintbrushVertical} title="Image Editor"
      subtitle={<span className="flex min-w-0 items-center gap-1.5"><span className="truncate" data-testid="document-summary">{doc.name} · {doc.width} × {doc.height}</span><SaveStatus state={editor.saveState} /></span>}
      center={(
        <div className="flex flex-wrap items-center justify-center gap-1 @4xl:flex-nowrap">
          <div className="flex items-center gap-0.5" role="group" aria-label="Add layer">
            <button type="button" className={addButton} onClick={() => imageInput.current?.click()} aria-label="Image" title="Add images"><ImageIcon className="size-3.5" aria-hidden="true" /><span className="hidden @xl:inline">Image</span></button>
            <button type="button" className={addButton} onClick={addText} aria-label="Text" title="Add text"><Type className="size-3.5" aria-hidden="true" /><span className="hidden @xl:inline">Text</span></button>
            <button type="button" className={addButton} onClick={() => addShape("rect")} aria-label="Rectangle" title="Add a rectangle"><Square className="size-3.5" aria-hidden="true" /><span className={short}>Rectangle</span></button>
            <button type="button" className={addButton} onClick={() => addShape("ellipse")} aria-label="Ellipse" title="Add an ellipse"><Circle className="size-3.5" aria-hidden="true" /><span className={short}>Ellipse</span></button>
            <button type="button" className={addButton} onClick={() => addShape("line")} aria-label="Line" title="Add a line"><Minus className="size-3.5" aria-hidden="true" /><span className={short}>Line</span></button>
          </div>
          <BarDivider />
          <button type="button" className={barButton("ghost")} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={barButton("ghost")} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
          <BarDivider />
          <div className="flex items-center gap-0.5" role="group" aria-label="Canvas size">
            <button type="button" className={barButton("ghost")} onClick={() => editor.selectedIds.length && fitCanvas(editor.selectedIds)} disabled={!editor.selectedIds.length} aria-label="Crop canvas to selection" title="Crop the canvas to the selected layers"><Crop className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={barButton("ghost")} onClick={() => fitCanvas()} disabled={!hasVisible} aria-label="Fit canvas to layers" title="Fit the canvas around every visible layer"><Frame className="size-3.5" aria-hidden="true" /></button>
          </div>
        </div>
      )}
      end={(
        <>
          <ProjectActions busy={busy} saving={saving} onNew={editor.showStart} onOpen={onOpenProject} onSave={() => void saveProject()} />
          <div ref={exportRef} className="relative ml-1">
            <button type="button" className={barButton("primary")} onClick={() => setExportOpen((open) => !open)} aria-expanded={exportOpen} aria-haspopup="dialog"><Download className="size-3.5" aria-hidden="true" /> Export</button>
            {exportOpen && <ExportPanel doc={doc} blobs={() => editor.assets.blobs()} onClose={() => setExportOpen(false)} />}
          </div>
        </>
      )}
    />
  )

  return (
    // Stacked (below the frame's @4xl), the page scrolls as one column: canvas, then layers, then properties.
    <div
      className="h-full min-h-0"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => {
        const files = [...event.dataTransfer.files]
        if (!files.length) return
        event.preventDefault()
        const project = files.find((file) => file.name.toLowerCase().endsWith(PROJECT_EXTENSION))
        if (project) onDropProject(project)
        else void addImages(files)
      }}
    >
      <input ref={imageInput} type="file" accept={IMAGE_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Choose images to add" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void addImages(files) }} />
      <EditorFrame topBar={topBar} layoutId="image-editor" testId="image-editor" leftLabel="Layers" rightLabel="Properties"
        left={<Panel label="Layers"><LayersPanel editor={editor} /></Panel>}
        right={<Panel label="Properties"><PropertiesPanel editor={editor} textRef={textRef} /></Panel>}>
        <CanvasArea label="Image canvas" className="h-[62svh] shrink-0 basis-auto @4xl:h-auto @4xl:shrink @4xl:basis-0" cardClassName="items-stretch"
          pill={notice ? (
            <div className={cn("flex max-w-xl items-center gap-2 rounded-xl border py-1 pr-1 pl-3.5 text-[12px] shadow-sm", notice.error ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-border bg-card/80 text-foreground/85")} role={notice.error ? "alert" : "status"}>
              <span className="min-w-0 flex-1 py-1">{notice.text}</span>
              <button type="button" aria-label="Dismiss" className="flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" onClick={() => setNotice(null)}><X className="size-3.5" aria-hidden="true" /></button>
            </div>
          ) : undefined}>
          <EditorCanvas editor={editor} doc={doc} assets={editor.assets} onEditText={editText} />
        </CanvasArea>
      </EditorFrame>
    </div>
  )
}

/** New, Open and Save project: icon buttons side by side, folded into a "Project" menu on a narrow editor. */
function ProjectActions({ busy, saving, onNew, onOpen, onSave }: { busy: boolean; saving: boolean; onNew: () => void; onOpen: () => void; onSave: () => void }) {
  const [open, setOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false) }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey) }
  }, [open])
  const actions = [
    { label: "New design", title: "Start a new design", icon: FilePlus2, onClick: onNew, disabled: false },
    { label: "Open project", title: "Open a project file", icon: FolderOpen, onClick: onOpen, disabled: busy },
    { label: "Save project", title: `Save as a project file (${PROJECT_EXTENSION})`, icon: saving ? LoaderCircle : Save, onClick: onSave, disabled: saving },
  ]
  return (
    <>
      <div className="hidden items-center gap-0.5 @2xl:flex">
        {actions.map(({ label, title, icon: Icon, onClick, disabled }) => (
          <button key={label} type="button" className={barButton("ghost")} onClick={onClick} disabled={disabled} title={title} aria-label={label}>
            <Icon className={cn("size-3.5", Icon === LoaderCircle && "animate-spin")} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div ref={root} className="relative @2xl:hidden">
        <button type="button" className={barButton("ghost")} aria-label="Project" title="Project" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ellipsis className="size-3.5" aria-hidden="true" />
        </button>
        {open && (
          <div role="menu" aria-label="Project" className="absolute top-full right-0 z-30 mt-2 w-52 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl">
            {actions.map(({ label, icon: Icon, onClick, disabled }) => (
              <button key={label} type="button" role="menuitem" disabled={disabled} onClick={() => { setOpen(false); onClick() }}
                className="flex h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-[12px] outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
                <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

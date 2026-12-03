"use client"

import * as React from "react"
import { Circle, Crop, Download, FilePlus2, FolderOpen, Frame, ImageIcon, LoaderCircle, LockKeyhole, Minus, Redo2, Save, Square, Type, Undo2, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  MAX_SIDE,
  addAsset,
  addLayer,
  createDocument,
  createImageLayer,
  createShapeLayer,
  createTextLayer,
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
    const fit = Math.min(1, MAX_SIDE / image.width, MAX_SIDE / image.height)
    let doc = createDocument(image.width * fit, image.height * fit, { name: fileStem(image.name.replace(/\.[a-z0-9]+$/i, "")), background: { kind: "transparent" } })
    doc = addAsset(doc, image.id, { name: image.name, type: image.type, width: image.width, height: image.height })
    const layer = createImageLayer(doc, image.id, doc.assets[image.id], { fill: true })
    editor.start(addLayer(doc, layer), new Map([[image.id, image.blob]]), layer.id)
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
  return <span className={cn("hidden truncate text-[11px] @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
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
  const tool = "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"

  return (
    <div
      className="@container flex h-full min-h-0 flex-col"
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

      <header className="flex min-h-12 items-center gap-3 border-b border-border py-2 pr-4 pl-4 md:pr-[196px]">
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">Image Editor</h1>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="document-summary">{doc.name} · {doc.width} × {doc.height}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-1 rounded-full border border-border bg-card/60 px-2 py-0.5 text-[10px] text-muted-foreground @6xl:flex"><LockKeyhole className="size-3 text-primary" aria-hidden="true" /> Stays on this device</span>
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5" role="toolbar" aria-label="Editor tools">
        <div className="flex items-center gap-0.5" role="group" aria-label="Add layer">
          <button type="button" className={tool} onClick={() => imageInput.current?.click()}><ImageIcon className="size-3.5" aria-hidden="true" /> Image</button>
          <button type="button" className={tool} onClick={addText}><Type className="size-3.5" aria-hidden="true" /> Text</button>
          <button type="button" className={tool} onClick={() => addShape("rect")} aria-label="Rectangle"><Square className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline">Rectangle</span></button>
          <button type="button" className={tool} onClick={() => addShape("ellipse")} aria-label="Ellipse"><Circle className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline">Ellipse</span></button>
          <button type="button" className={tool} onClick={() => addShape("line")} aria-label="Line"><Minus className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline">Line</span></button>
        </div>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <button type="button" className={tool} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <div className="flex items-center gap-0.5" role="group" aria-label="Canvas size">
          <button type="button" className={tool} onClick={() => editor.selectedIds.length && fitCanvas(editor.selectedIds)} disabled={!editor.selectedIds.length} aria-label="Crop canvas to selection" title="Crop the canvas to the selected layers"><Crop className="size-3.5" aria-hidden="true" /><span className="hidden @5xl:inline">Crop to selection</span></button>
          <button type="button" className={tool} onClick={() => fitCanvas()} disabled={!hasVisible} aria-label="Fit canvas to layers" title="Fit the canvas around every visible layer"><Frame className="size-3.5" aria-hidden="true" /><span className="hidden @5xl:inline">Fit to layers</span></button>
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className={tool} onClick={editor.showStart} title="Start a new design" aria-label="New design"><FilePlus2 className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">New</span></button>
          <button type="button" className={tool} onClick={onOpenProject} disabled={busy} title="Open a project file" aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Open</span></button>
          <button type="button" className={tool} onClick={() => void saveProject()} disabled={saving} title={`Save as a project file (${PROJECT_EXTENSION})`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Save project</span></button>
          <div ref={exportRef} className="relative ml-1">
            <ActionButton size="sm" onClick={() => setExportOpen((open) => !open)} aria-expanded={exportOpen} aria-haspopup="dialog"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
            {exportOpen && <ExportPanel doc={doc} blobs={() => editor.assets.blobs()} onClose={() => setExportOpen(false)} />}
          </div>
        </div>
      </div>

      {notice && (
        <div className={cn("flex items-start gap-2 border-b px-4 py-2 text-[11px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={notice.error ? "alert" : "status"}>
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" className="shrink-0 rounded p-0.5 hover:bg-accent" onClick={() => setNotice(null)}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col @2xl:flex-row">
        <div className="flex h-[58svh] min-h-[300px] shrink-0 @2xl:h-auto @2xl:min-h-0 @2xl:flex-1 @2xl:shrink">
          <EditorCanvas editor={editor} doc={doc} assets={editor.assets} onEditText={editText} />
        </div>
        <aside className="flex min-h-0 flex-col border-border bg-card/40 @2xl:w-[256px] @2xl:shrink-0 @2xl:overflow-y-auto @2xl:border-l @5xl:w-[288px]" aria-label="Layers and properties">
          <div className="border-b border-border"><LayersPanel editor={editor} /></div>
          <PropertiesPanel editor={editor} textRef={textRef} />
        </aside>
      </div>
    </div>
  )
}

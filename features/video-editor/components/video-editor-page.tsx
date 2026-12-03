"use client"

import * as React from "react"
import { Download, FilePlus2, FolderOpen, LoaderCircle, LockKeyhole, Redo2, Save, Type, Undo2, X, ZoomIn } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addClip, addZoom, createMediaClip, createProject, createTextClip, duplicateClip, findClip, findZoom, projectDuration, removeAsset, removeClip, removeZoom,
  rippleDelete, splitAt, trackFor, updateZoom, zoomEnd,
  type Asset, type FocusPoint, type VideoProject,
} from "../model/document"
import { PROJECT_EXTENSION, fileStem } from "../model/project"
import { stepFrames } from "../model/timeline-scale"
import { useVideoEditor, type SaveState, type VideoEditor } from "../hooks/use-video-editor"
import { packProject, unpackProject } from "../lib/project-file"
import type { PreviewPlayer } from "../lib/preview-player"
import { ExportDialog } from "./export-dialog"
import { Inspector } from "./inspector"
import { MediaBin } from "./media-bin"
import { Preview } from "./preview"
import { Timeline, type TimelineActions } from "./timeline"
import styles from "./video-editor.module.css"

const PROJECT_ACCEPT = `${PROJECT_EXTENSION},application/zip`

type Notice = { text: string; error?: boolean }

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t autosave", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return <span className={cn("hidden truncate text-[11px] @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
}

export function VideoEditorPage({ route }: { route: WorkspaceRoute }) {
  const editor = useVideoEditor()
  if (!editor.doc) {
    return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>
  }
  return <Workspace editor={editor} doc={editor.doc} route={route} />
}

function Workspace({ editor, doc, route }: { editor: VideoEditor; doc: VideoProject; route: WorkspaceRoute }) {
  const [player, setPlayer] = React.useState<PreviewPlayer | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(() => (editor.restoreError ? { text: editor.restoreError, error: true } : null))
  const [exporting, setExporting] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const projectInput = React.useRef<HTMLInputElement>(null)
  const { commit, select, undo, redo } = editor
  const latest = React.useRef({ doc, selectedId: editor.selectedId })
  React.useEffect(() => { latest.current = { doc: editor.present ?? doc, selectedId: editor.selectedId } })
  const onPlayer = React.useCallback((made: PreviewPlayer | null) => setPlayer(made), [])

  const playhead = () => player?.time ?? 0

  const actions: TimelineActions = React.useMemo(() => ({
    split: () => {
      const { doc: current, selectedId } = latest.current
      const result = splitAt(current, player?.time ?? 0, selectedId ? [selectedId] : [])
      if (!result.created.length) return setNotice({ text: "Nothing to split: move the playhead over a clip on an unlocked track." })
      commit(result.doc)
    },
    remove: (ripple: boolean) => {
      const { doc: current, selectedId } = latest.current
      if (!selectedId) return
      const next = findZoom(current, selectedId) ? removeZoom(current, selectedId) : ripple ? rippleDelete(current, selectedId) : removeClip(current, selectedId)
      if (next === current) return
      commit(next)
      select(null)
    },
    duplicate: () => {
      const { doc: current, selectedId } = latest.current
      const region = findZoom(current, selectedId)
      if (region) {
        const { id: _id, start: _start, ...settings } = region
        const made = addZoom(current, zoomEnd(region), settings)
        commit(made.doc)
        select(made.id)
        return
      }
      const copy = selectedId ? duplicateClip(current, selectedId) : null
      if (!copy) return
      commit(copy.doc)
      select(copy.id)
    },
    addZoom: (at?: number) => {
      const made = addZoom(latest.current.doc, at ?? player?.time ?? 0)
      commit(made.doc)
      select(made.id)
    },
  }), [commit, select, player])

  /** Aims the selected zoom region; a drag on the preview is one undo step. */
  const aimZoom = React.useCallback((focus: FocusPoint, phase: "move" | "end") => {
    const { doc: current, selectedId } = latest.current
    if (!selectedId || !findZoom(current, selectedId)) return
    const next = updateZoom(current, selectedId, { focus })
    if (phase === "move") editor.preview(next)
    else commit(next)
  }, [commit, editor])

  function addAsset(asset: Asset) {
    const clip = createMediaClip(asset, playhead())
    const track = trackFor(doc, clip.kind)
    const next = track ? addClip(doc, track.id, clip) : null
    if (!next) return setNotice({ text: `There’s no unlocked ${asset.kind === "audio" ? "audio" : "video"} track for “${asset.name}”. Unlock one or add a track.`, error: true })
    commit(next)
    select(clip.id)
  }

  function addTitle() {
    const clip = createTextClip(playhead())
    // Titles go on the top unlocked video track, over the pictures.
    const track = doc.tracks.find((item) => item.kind === "video" && !item.locked)
    const next = track ? addClip(doc, track.id, clip) : null
    if (!next) return setNotice({ text: "There’s no unlocked video track for a title.", error: true })
    commit(next)
    select(clip.id)
  }

  async function importFiles(files: File[]) {
    setNotice(null)
    const failed = await editor.importMedia(files)
    if (failed.length) setNotice({ text: `Couldn’t add ${failed.join("; ")}.`, error: true })
  }

  async function openProject(file: File) {
    setBusy(true)
    setNotice(null)
    try {
      const { doc: opened, blobs } = await unpackProject(file)
      player?.pause()
      editor.start(opened, blobs)
      player?.seek(0)
      setNotice({ text: `Opened “${file.name}”.` })
    } catch (caught) {
      setNotice({ text: `This project couldn’t be opened. ${caught instanceof Error ? caught.message : ""}`.trim(), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function saveProject() {
    setBusy(true)
    try {
      const blob = await packProject(doc, editor.media.blobs())
      downloadPdfArtifact(blob, `${fileStem(doc.name)}${PROJECT_EXTENSION}`)
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "The project couldn’t be saved.", error: true })
    } finally {
      setBusy(false)
    }
  }

  function newProject() {
    const hasWork = Object.keys(doc.assets).length > 0 || projectDuration(doc) > 0
    if (hasWork && !window.confirm("Start a new project? The open one is replaced (save it as a project file first to keep it).")) return
    player?.pause()
    editor.start(createProject({ width: doc.width, height: doc.height, fps: doc.fps, background: doc.background }))
    player?.seek(0)
    setNotice(null)
  }

  // Shortcuts, anywhere in the editor except while typing in a field. Ctrl+K, Ctrl+B and Ctrl+Shift+B stay the app's.
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (exporting || event.defaultPrevented || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      const mod = event.ctrlKey || event.metaKey
      if (mod) {
        if (event.altKey) return
        if (key === "z" && !event.shiftKey) { event.preventDefault(); undo() }
        else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo() }
        else if (key === "d") { event.preventDefault(); actions.duplicate() }
        return
      }
      if (event.altKey || !player) return
      const fps = latest.current.doc.fps
      switch (key) {
        case " ":
          // A focused button handles Space itself.
          if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) return
          event.preventDefault()
          player.toggle()
          break
        case "k":
          player.pause()
          break
        case "l":
          player.play(player.rate >= 1 ? Math.min(4, player.rate * 2) : 1)
          break
        case "j":
          player.play(player.rate <= -1 ? Math.max(-4, player.rate * 2) : -1)
          break
        case "arrowleft":
        case "arrowright":
          event.preventDefault()
          player.pause()
          player.seek(stepFrames(player.time, fps, (key === "arrowleft" ? -1 : 1) * (event.shiftKey ? fps : 1)))
          break
        case "home":
          event.preventDefault()
          player.seek(0)
          break
        case "end":
          event.preventDefault()
          player.seek(projectDuration(latest.current.doc))
          break
        case "s":
          event.preventDefault()
          actions.split()
          break
        case "z":
          event.preventDefault()
          actions.addZoom()
          break
        case "delete":
        case "backspace":
          if (!latest.current.selectedId) return
          event.preventDefault()
          actions.remove(event.shiftKey)
          break
        case "escape":
          select(null)
          break
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [player, actions, undo, redo, select, exporting])

  // 40px+ touch targets (h-11: the root font size is 15px) while the editor is stacked (phones, tablets); compact once the panels sit side by side.
  const tool = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 @4xl:h-8 @4xl:min-w-0 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
  const selectedClip = editor.selectedId ? findClip(doc, editor.selectedId) : null

  return (
    <div
      className={cn(styles.root, "@container flex h-full min-h-0 flex-col overflow-y-auto @4xl:overflow-hidden")}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => {
        const files = [...event.dataTransfer.files]
        if (!files.length) return
        event.preventDefault()
        const project = files.find((file) => file.name.toLowerCase().endsWith(PROJECT_EXTENSION))
        if (project) void openProject(project)
        else void importFiles(files)
      }}
    >
      <input ref={projectInput} type="file" accept={PROJECT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />

      <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border py-2 pr-4 pl-4 md:pr-[196px]">
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">{route.title}</h1>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="document-summary">{doc.name} · {doc.width} × {doc.height} · {doc.fps} fps</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-1 rounded-full border border-border bg-card/60 px-2 py-0.5 text-[10px] text-muted-foreground @6xl:flex"><LockKeyhole className="size-3 text-primary" aria-hidden="true" /> Stays on this device</span>
        </span>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-3 py-1.5" role="toolbar" aria-label="Editor tools">
        <button type="button" className={tool} onClick={addTitle}><Type className="size-3.5" aria-hidden="true" /> Title</button>
        <button type="button" className={tool} onClick={() => actions.addZoom()} title="Add a zoom region at the playhead (Z)" aria-keyshortcuts="Z"><ZoomIn className="size-3.5" aria-hidden="true" /> Zoom</button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <button type="button" className={tool} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className={tool} onClick={newProject} title="Start a new project" aria-label="New project"><FilePlus2 className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">New</span></button>
          <button type="button" className={tool} onClick={() => projectInput.current?.click()} disabled={busy} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Open</span></button>
          <button type="button" className={tool} onClick={() => void saveProject()} disabled={busy} title={`Save as a project file (${PROJECT_EXTENSION}) with its media`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Save project</span></button>
          <ActionButton size="sm" className="ml-1" contentClassName="h-11 @4xl:h-8" onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
        </div>
      </div>

      {notice && (
        <div className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[11px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={notice.error ? "alert" : "status"} data-testid="editor-notice">
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={() => { setNotice(null); editor.dismissRestoreError() }}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}

      <div className="grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[200px_minmax(0,1fr)_264px] @4xl:grid-rows-[minmax(240px,1fr)_auto] @6xl:grid-cols-[232px_minmax(0,1fr)_280px]">
        <aside className="order-3 max-h-[320px] min-h-0 overflow-hidden border-t border-border @4xl:order-none @4xl:col-start-1 @4xl:row-start-1 @4xl:max-h-none @4xl:border-t-0 @4xl:border-r" aria-label="Media bin">
          <MediaBin doc={doc} media={editor.media} importing={editor.importing} onImport={(files) => void importFiles(files)} onAdd={addAsset} onRemove={(asset) => { commit(removeAsset(doc, asset.id)); if (selectedClip && selectedClip.clip.kind !== "text" && selectedClip.clip.assetId === asset.id) select(null) }} />
        </aside>
        <div className="order-1 flex min-h-[220px] min-w-0 flex-col @4xl:order-none @4xl:col-start-2 @4xl:row-start-1 @4xl:min-h-0">
          <Preview doc={doc} media={editor.media} onPlayer={onPlayer} aiming={editor.selectedZoom} onAim={aimZoom} />
        </div>
        <aside className="order-4 min-h-0 border-t border-border bg-card/40 @4xl:order-none @4xl:col-start-3 @4xl:row-start-1 @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l" aria-label="Properties">
          <Inspector editor={editor} doc={doc} player={player} />
        </aside>
        <div className="order-2 min-w-0 @4xl:order-none @4xl:col-span-3 @4xl:row-start-2 @4xl:max-h-[42svh] @4xl:overflow-y-auto">
          <Timeline editor={editor} doc={doc} player={player} actions={actions} onNotice={(text) => setNotice({ text, error: true })} />
        </div>
      </div>

      {exporting && <ExportDialog doc={doc} media={editor.media} onClose={() => setExporting(false)} />}
    </div>
  )
}

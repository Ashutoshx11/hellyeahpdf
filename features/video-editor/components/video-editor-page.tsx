"use client"

import * as React from "react"
import { Download, Ellipsis, FilePlus2, FolderOpen, Keyboard, LoaderCircle, Redo2, Save, Type, Undo2, X, ZoomIn } from "lucide-react"

import { MenuButton, MenuItem } from "@/components/media-tools/menu"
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
import { ShortcutsDialog } from "./shortcuts-dialog"
import { Timeline, type TimelineActions } from "./timeline"
import { divider, isTyping, toolButton } from "./ui"
import styles from "./video-editor.module.css"

const PROJECT_ACCEPT = `${PROJECT_EXTENSION},application/zip`

type Notice = { text: string; error?: boolean }

function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved", failed: "Couldn’t autosave", off: "Autosave off" }[state]
  const title = { idle: "", saving: "Saving on this device…", saved: "Saved on this device", failed: "Couldn’t autosave on this device", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return <span className={cn("hidden truncate text-[11px] whitespace-nowrap @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" title={title} data-testid="save-status" data-state={state}>{text}</span>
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
  const [showShortcuts, setShowShortcuts] = React.useState(false)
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

  const addTitleRef = React.useRef(() => {})
  React.useEffect(() => { addTitleRef.current = addTitle })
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
      if (exporting || showShortcuts || event.defaultPrevented || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      const mod = event.ctrlKey || event.metaKey
      if (mod) {
        if (event.altKey) return
        if (key === "z" && !event.shiftKey) { event.preventDefault(); undo() }
        else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo() }
        else if (key === "d") { event.preventDefault(); actions.duplicate() }
        return
      }
      if (event.key === "?" && !event.altKey) { event.preventDefault(); player?.pause(); setShowShortcuts(true); return }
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
        case "t":
          event.preventDefault()
          addTitleRef.current()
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
  }, [player, actions, undo, redo, select, exporting, showShortcuts])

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

      {/* One header row side by side; stacked, the tools go on a second row and New, Open and Keyboard shortcuts into
          the More menu. The app's floating buttons sit over the top right corner, so the first row keeps clear of them. */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-1.5 @4xl:flex-nowrap">
        <div className="flex min-w-0 flex-1 items-baseline gap-2 @4xl:max-w-fit">
          <h1 className="shrink-0 text-[13px] font-semibold tracking-tight">{route.title}</h1>
          <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" title={`${doc.name} · ${doc.width} × ${doc.height} · ${doc.fps} fps`} data-testid="document-summary">{doc.name} · {doc.width} × {doc.height} · {doc.fps} fps</span>
        </div>
        <span className="order-2 h-0 basis-full @4xl:hidden" aria-hidden="true" />
        <div className="order-3 -ml-2 flex items-center gap-0.5 @4xl:order-none @4xl:ml-0" role="toolbar" aria-label="Editor tools">
          <button type="button" className={toolButton} onClick={addTitle} aria-label="Title" title="Add a title at the playhead (T)" aria-keyshortcuts="T"><Type className="size-3.5" aria-hidden="true" /><span className="hidden @lg:inline @4xl:hidden @6xl:inline" aria-hidden="true">Title</span></button>
          <button type="button" className={toolButton} onClick={() => actions.addZoom()} aria-label="Zoom" title="Add a zoom region at the playhead (Z)" aria-keyshortcuts="Z"><ZoomIn className="size-3.5" aria-hidden="true" /><span className="hidden @lg:inline @4xl:hidden @6xl:inline" aria-hidden="true">Zoom</span></button>
          {divider}
          <button type="button" className={toolButton} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={toolButton} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        </div>
        <span className="order-1 ml-auto flex shrink-0 items-center gap-1 md:mr-[180px] @4xl:order-none @4xl:md:mr-0">
          <SaveStatus state={editor.saveState} />
        </span>
        <span className="order-4 -mr-2 ml-auto flex items-center gap-0.5 @4xl:order-none @4xl:ml-0 @4xl:md:mr-[180px]" role="toolbar" aria-label="Project">
          {/* Side by side: the project's actions as icons. Stacked: in the More menu, to keep one row. */}
          <span className="hidden items-center gap-0.5 @4xl:flex">
            <button type="button" className={toolButton} onClick={() => { player?.pause(); setShowShortcuts(true) }} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-haspopup="dialog" data-testid="open-shortcuts"><Keyboard className="size-3.5" aria-hidden="true" /></button>
            {divider}
            <button type="button" className={toolButton} onClick={newProject} title="New project (start over)" aria-label="New project"><FilePlus2 className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={toolButton} onClick={() => projectInput.current?.click()} disabled={busy} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /></button>
          </span>
          <MenuButton className="@4xl:hidden" buttonClassName={toolButton} label="More" menuLabel="Project" align="end" icon={<Ellipsis className="size-4" aria-hidden="true" />}>
            {(close) => (
              <>
                <MenuItem icon={<FilePlus2 />} label="New project" onSelect={() => { close(); newProject() }} />
                <MenuItem icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={busy} onSelect={() => { close(); projectInput.current?.click() }} />
                <MenuItem icon={<Keyboard />} label="Keyboard shortcuts" hint="?" onSelect={() => { close(); player?.pause(); setShowShortcuts(true) }} />
              </>
            )}
          </MenuButton>
          <button type="button" className={toolButton} onClick={() => void saveProject()} disabled={busy} title={`Save as a project file (${PROJECT_EXTENSION}) with its media`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /></button>
          <ActionButton size="sm" className="ml-1.5" contentClassName="h-11 @4xl:h-8" onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
        </span>
      </header>

      {notice && (
        <div className={cn("flex shrink-0 items-center gap-2 border-b px-4 py-2 text-[12px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={notice.error ? "alert" : "status"} data-testid="editor-notice">
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:-my-1 @4xl:size-6" onClick={() => { setNotice(null); editor.dismissRestoreError() }}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}

      <div className="grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[184px_minmax(0,1fr)_264px] @4xl:grid-rows-[minmax(240px,1fr)_auto] @6xl:grid-cols-[208px_minmax(0,1fr)_288px] @7xl:grid-cols-[232px_minmax(0,1fr)_304px]">
        <aside className="order-3 max-h-[320px] min-h-0 overflow-hidden border-t border-border @4xl:order-none @4xl:col-start-1 @4xl:row-start-1 @4xl:max-h-none @4xl:border-t-0 @4xl:border-r" aria-label="Media bin">
          <MediaBin doc={doc} media={editor.media} importing={editor.importing} onImport={(files) => void importFiles(files)} onAdd={addAsset} onRemove={(asset) => { commit(removeAsset(doc, asset.id)); if (selectedClip && selectedClip.clip.kind !== "text" && selectedClip.clip.assetId === asset.id) select(null) }} />
        </aside>
        {/* Stacked, the preview is as tall as the video needs at this width (up to 56% of the screen). */}
        <div style={{ "--ve-ratio": doc.width / doc.height } as React.CSSProperties} className="order-1 flex h-[min(56svh,calc((100cqw_-_24px)/var(--ve-ratio)_+_24px))] min-h-[200px] min-w-0 flex-col @4xl:order-none @4xl:col-start-2 @4xl:row-start-1 @4xl:h-auto @4xl:min-h-0">
          <Preview doc={doc} media={editor.media} onPlayer={onPlayer} aiming={editor.selectedZoom} onAim={aimZoom} />
        </div>
        <aside className="order-4 min-h-0 border-t border-border bg-card/40 @4xl:order-none @4xl:col-start-3 @4xl:row-start-1 @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l" aria-label="Properties">
          <Inspector editor={editor} doc={doc} player={player} />
        </aside>
        <div className="order-2 min-w-0 @4xl:order-none @4xl:col-span-3 @4xl:row-start-2 @4xl:max-h-[44svh] @4xl:overflow-y-auto">
          <Timeline editor={editor} doc={doc} player={player} actions={actions} onNotice={(text) => setNotice({ text, error: true })} />
        </div>
      </div>

      {exporting && <ExportDialog doc={doc} media={editor.media} onClose={() => setExporting(false)} />}
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
    </div>
  )
}

"use client"

import * as React from "react"
import { Clapperboard, Download, Ellipsis, FilePlus2, FolderOpen, Keyboard, LoaderCircle, Redo2, Save, Type, Undo2, X, ZoomIn } from "lucide-react"

import { MenuButton, MenuItem } from "@/components/media-tools/menu"
import { useStacked } from "@/components/media-tools/use-stacked"
import { BarDivider, barButton, CanvasArea, CanvasPill, EditorFrame, EditorTopBar } from "@/components/studio-editor/kit"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addClip, addZoom, createMediaClip, createProject, createTextClip, duplicateClip, findClip, findZoom, projectDuration, removeAsset, removeClip, removeZoom,
  rippleDelete, splitAt, trackFor, updateZoom, zoomEnd,
  type Asset, type FocusPoint, type VideoProject,
} from "../model/document"
import { MEDIA_ACCEPT } from "../model/media"
import { PROJECT_EXTENSION, fileStem } from "../model/project"
import { stepFrames } from "../model/timeline-scale"
import { useVideoEditor, type SaveState, type VideoEditor } from "../hooks/use-video-editor"
import { packProject, unpackProject } from "../lib/project-file"
import type { PreviewPlayer } from "../lib/preview-player"
import { ExportDialog } from "./export-dialog"
import { Inspector } from "./inspector"
import { LibraryPanel, type TitleStyle } from "./library-panel"
import { Preview } from "./preview"
import { ShortcutsDialog } from "./shortcuts-dialog"
import { Timeline, type TimelineActions } from "./timeline"
import { isTyping } from "./ui"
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
  const mediaInput = React.useRef<HTMLInputElement>(null)
  const { probe, stacked } = useStacked()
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
  React.useEffect(() => { addTitleRef.current = () => addTitle() })
  function addTitle(look?: TitleStyle) {
    const plain = createTextClip(playhead(), look?.text)
    // A look is sized for 1080 lines; scale it to the project's frame.
    const scale = doc.height / 1080
    const clip = look ? {
      ...plain,
      ...look.style,
      size: Math.round((look.style.size ?? plain.size) * scale),
      transform: { ...plain.transform, y: Math.round((look.y ?? 0) * doc.height) },
    } : plain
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
    editor.start(createProject({ width: doc.width, height: doc.height, fps: doc.fps, background: doc.background, wallpaper: doc.wallpaper }))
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
  const openShortcuts = () => { player?.pause(); setShowShortcuts(true) }
  const toolButton = barButton("ghost")

  // Side by side the tools sit by the title; stacked, on a row of their own so the title keeps its room.
  const editorTools = (
    <span className="flex items-center gap-0.5" role="toolbar" aria-label="Editor tools">
      <button type="button" className={toolButton} onClick={() => addTitle()} aria-label="Title" title="Add a title at the playhead (T)" aria-keyshortcuts="T"><Type className="size-3.5" aria-hidden="true" /><span className="hidden @6xl:inline" aria-hidden="true">Title</span></button>
      <button type="button" className={toolButton} onClick={() => actions.addZoom()} aria-label="Zoom" title="Add a zoom region at the playhead (Z)" aria-keyshortcuts="Z"><ZoomIn className="size-3.5" aria-hidden="true" /><span className="hidden @6xl:inline" aria-hidden="true">Zoom</span></button>
      <BarDivider />
      <button type="button" className={toolButton} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={toolButton} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
    </span>
  )

  const topBar = (
    <>
      {/* Tells the page whether the editor is stacked (the @4xl container query), to place the timeline. */}
      <span ref={probe} className="pointer-events-none absolute hidden size-px @4xl:block" aria-hidden="true" />
      <EditorTopBar icon={Clapperboard} title={route.title}
        subtitle={<span title={`${doc.name} · ${doc.width} × ${doc.height} · ${doc.fps} fps`} data-testid="document-summary">{doc.name} · {doc.width} × {doc.height} · {doc.fps} fps</span>}
        start={stacked ? undefined : editorTools}
        center={stacked ? editorTools : undefined}
        end={(
          <span className="flex items-center gap-0.5" role="toolbar" aria-label="Project">
            <SaveStatus state={editor.saveState} />
            {/* Side by side: the project's actions as icons. Stacked: in the More menu, to keep one row. */}
            <span className="hidden items-center gap-0.5 @4xl:flex">
              <button type="button" className={toolButton} onClick={openShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-haspopup="dialog" data-testid="open-shortcuts"><Keyboard className="size-3.5" aria-hidden="true" /></button>
              <BarDivider />
              <button type="button" className={toolButton} onClick={newProject} title="New project (start over)" aria-label="New project"><FilePlus2 className="size-3.5" aria-hidden="true" /></button>
              <button type="button" className={toolButton} onClick={() => projectInput.current?.click()} disabled={busy} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /></button>
            </span>
            <MenuButton className="@4xl:hidden" buttonClassName={toolButton} label="More" menuLabel="Project" align="end" icon={<Ellipsis className="size-4" aria-hidden="true" />}>
              {(close) => (
                <>
                  <MenuItem icon={<FilePlus2 />} label="New project" onSelect={() => { close(); newProject() }} />
                  <MenuItem icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={busy} onSelect={() => { close(); projectInput.current?.click() }} />
                  <MenuItem icon={<Keyboard />} label="Keyboard shortcuts" hint="?" onSelect={() => { close(); openShortcuts() }} />
                </>
              )}
            </MenuButton>
            <button type="button" className={toolButton} onClick={() => void saveProject()} disabled={busy} title={`Save as a project file (${PROJECT_EXTENSION}) with its media`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={cn(barButton("primary"), "ml-1.5")} onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog" data-testid="export"><Download className="size-3.5" aria-hidden="true" /> Export</button>
          </span>
        )} />
      {notice && (
        <div className={cn("flex shrink-0 items-center gap-2 border-b px-4 py-2 text-[12px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-foreground/[0.03] text-muted-foreground")} role={notice.error ? "alert" : "status"} data-testid="editor-notice">
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:-my-1 @4xl:size-6" onClick={() => { setNotice(null); editor.dismissRestoreError() }}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}
    </>
  )

  const timeline = (
    <div className="min-w-0 shrink-0 border-t border-border @4xl:max-h-[44svh] @4xl:overflow-y-auto" data-testid="timeline-area">
      <Timeline editor={editor} doc={doc} player={player} actions={actions} onNotice={(text) => setNotice({ text, error: true })} />
    </div>
  )

  return (
    <div
      className={cn(styles.root, "@container h-full min-h-0 overflow-y-auto @4xl:overflow-hidden")}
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

      <EditorFrame topBar={topBar} testId="video-editor" className="h-auto min-h-full @4xl:h-full" layoutId="video-editor" fullscreenKey={false} leftLabel="Media" rightLabel="Properties"
        left={(
          <LibraryPanel doc={doc} media={editor.media} importing={editor.importing} onImport={(files) => void importFiles(files)} onAdd={addAsset} onAddTitle={addTitle}
            onRemove={(asset) => { commit(removeAsset(doc, asset.id)); if (selectedClip && selectedClip.clip.kind !== "text" && selectedClip.clip.assetId === asset.id) select(null) }} />
        )}
        right={(
          <aside aria-label="Properties" className="flex h-full min-h-0 flex-col bg-card/30 @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:[scrollbar-gutter:stable]">
            <Inspector editor={editor} doc={doc} player={player} />
          </aside>
        )}
        below={stacked ? undefined : timeline}>
        {/* Stacked, the preview is as tall as the video needs at this width (up to 56% of the screen). */}
        <CanvasArea label="Preview" className="h-[min(56svh,calc((100cqw_-_26px)/var(--ve-ratio)_+_26px))] min-h-[200px] flex-none @4xl:h-auto @4xl:min-h-[240px] @4xl:flex-1"
          pill={stacked || Object.keys(doc.assets).length ? undefined : <CanvasPill icon={Clapperboard} onClick={() => mediaInput.current?.click()}>Import videos, images and sound</CanvasPill>}>
          <div className="absolute inset-0 flex" style={{ "--ve-ratio": doc.width / doc.height } as React.CSSProperties}>
            <Preview doc={doc} media={editor.media} onPlayer={onPlayer} aiming={editor.selectedZoom} onAim={aimZoom} />
          </div>
        </CanvasArea>
        {stacked && timeline}
      </EditorFrame>

      <input ref={mediaInput} type="file" multiple accept={MEDIA_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose media to import" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void importFiles(files) }} />
      {exporting && <ExportDialog doc={doc} media={editor.media} onClose={() => setExporting(false)} />}
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
    </div>
  )
}

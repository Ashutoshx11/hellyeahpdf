"use client"

import * as React from "react"
import {
  AudioLines, Captions, Download, Ellipsis, FilePlus2, Flag, FolderOpen, Image as ImageIcon, Keyboard, LoaderCircle, Magnet, Maximize2, Mic, Pause, Play, Redo2, Save, Scissors,
  SkipBack, SlidersHorizontal, Square, Undo2, X,
} from "lucide-react"

import { MenuButton, MenuItem } from "@/components/media-tools/menu"
import { ZoomControl } from "@/components/media-tools/timeline"
import { useStacked } from "@/components/media-tools/use-stacked"
import { BarDivider, barButton, CanvasArea, EditorFrame, EditorTopBar, PanelTabs } from "@/components/studio-editor/kit"
import { EditorLayoutContext } from "@/components/studio-editor/layout"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { formatTime } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import {
  addAsset, addClip, addTrack, deleteClip, fileStem, findClip, onGrid, PROJECT_RATE, rippleDelete, splitAt, splitClip,
  type PodcastDocument, type TrackKind,
} from "../model/document"
import { PROJECT_EXTENSION } from "../model/project"
import { packProject } from "../lib/projects"
import { usePodcastEditor, type PodcastEditor, type SaveState } from "../hooks/use-podcast-editor"
import { ChaptersPanel, ClipPanel, EpisodePanel, Shortcuts } from "./edit-panels"
import { EpisodeStage } from "./episode-stage"
import { AudiogramPanel, ExportPanel } from "./output-panels"
import { MAX_ZOOM, MIN_ZOOM, Timeline, type TimelineHandle } from "./timeline"
import { TranscriptPanel } from "./transcript-panel"
import { Dialog, ProgressBar } from "./ui"

const ZOOM_RANGE = { min: MIN_ZOOM, max: MAX_ZOOM }

const AUDIO_ACCEPT = "audio/*,video/mp4,video/webm,video/quicktime,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm,.mp4,.mov"
const PROJECT_ACCEPT = `${PROJECT_EXTENSION},application/zip`

/** The left panel edits the episode; the right one turns it into files. */
const EDIT_TABS = [
  { value: "clip", label: "Clip", icon: AudioLines },
  { value: "episode", label: "Episode", icon: SlidersHorizontal },
  { value: "chapters", label: "Chapters", icon: Flag },
] as const
const OUTPUT_TABS = [
  { value: "transcript", label: "Transcript", icon: Captions },
  { value: "audiogram", label: "Audiogram", icon: ImageIcon },
  { value: "export", label: "Export", icon: Download },
] as const
type EditTab = (typeof EDIT_TABS)[number]["value"]
type OutputTab = (typeof OUTPUT_TABS)[number]["value"]

/** A side panel: icon tabs over the chosen tab's sections. */
function TabbedPanel<T extends string>({ label, idBase, tabs, value, onChange, children }: {
  label: string
  idBase: string
  tabs: readonly { value: T; label: string; icon: React.ComponentType<{ className?: string }> }[]
  value: T
  onChange: (value: T) => void
  children: React.ReactNode
}) {
  const panelId = `${idBase}-panel`
  return (
    <aside aria-label={label} className="flex h-full min-h-0 flex-col bg-card/30">
      <div className="shrink-0 border-b border-border p-3">
        <PanelTabs label={label} idBase={idBase} panelId={panelId} value={value} tabs={tabs} onChange={onChange} />
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={`${idBase}-tab-${value}`} className="min-h-0 flex-1 @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:[scrollbar-gutter:stable]">
        {children}
      </div>
    </aside>
  )
}

/** The top bar's Export: opens the Export tab, showing the right panel if it was hidden. */
function ExportButton({ onOpen }: { onOpen: () => void }) {
  const layout = React.useContext(EditorLayoutContext)
  return (
    <button type="button" className={cn(barButton("primary"), "ml-1.5")} data-testid="export" title="Export the episode as audio"
      onClick={() => { if (layout?.prefs.hideRight) layout.update({ hideRight: false }); onOpen() }}>
      <Download className="size-3.5" aria-hidden="true" /> Export
    </button>
  )
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

export function PodcastEditorPage({ route }: { route: WorkspaceRoute }) {
  const editor = usePodcastEditor()
  if (editor.phase === "loading" || !editor.doc) {
    return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the editor…</div>
  }
  return <Workspace editor={editor} doc={editor.doc} title={route.title} />
}

function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t autosave", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return <span className={cn("hidden truncate text-[11px] @2xl:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
}

function Workspace({ editor, doc, title }: { editor: PodcastEditor; doc: PodcastDocument; title: string }) {
  const [editTab, setEditTab] = React.useState<EditTab>("clip")
  const [outputTab, setOutputTab] = React.useState<OutputTab>("transcript")
  const { probe, stacked } = useStacked()
  const [zoom, setZoom] = React.useState(20)
  const [snapping, setSnapping] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [showShortcuts, setShowShortcuts] = React.useState(false)
  const timeline = React.useRef<TimelineHandle>(null)
  const audioInput = React.useRef<HTMLInputElement>(null)
  const projectInput = React.useRef<HTMLInputElement>(null)
  const target = React.useRef<{ trackId: string; at?: number }>({ trackId: doc.tracks[0].id })
  const { undo, redo, togglePlay, seek, commit, playhead, selectedClip, setNotice } = editor

  /** Reads files onto a track one after another: the first at `at` (or after the track's last clip), the rest after it. */
  const importAudio = React.useCallback(async (files: File[], trackId: string, at?: number) => {
    setNotice(null)
    const failed: string[] = []
    let next = at
    for (const file of files) {
      const error = await editor.addRecording(file, (current, id, analysis) => {
        const withAsset = addAsset(current, id, {
          name: file.name, type: file.type || "application/octet-stream", duration: analysis.frames / PROJECT_RATE, channels: analysis.channels, bytes: file.size, origin: "import",
        })
        const made = addClip(withAsset, trackId, id, next)
        if (!made.id) return current
        const clip = findClip(made.doc, made.id)!
        next = clip.start + clip.duration
        editor.selectClip(made.id)
        return made.doc
      })
      if (error) failed.push(`${file.name}: ${error}`)
    }
    if (failed.length) setNotice({ text: `Couldn’t add ${failed.join(" ")}`, error: true })
  }, [editor, setNotice])

  function chooseAudio(trackId: string, at?: number) {
    target.current = { trackId, at }
    audioInput.current?.click()
  }

  function addTrackOf(kind: TrackKind) {
    const made = addTrack(doc, kind)
    if (!made.id) return
    commit((current) => addTrack(current, kind).doc)
  }

  async function saveProject() {
    setSaving(true)
    try {
      const blob = await packProject(editor.present ?? doc, editor.blobs())
      downloadPdfArtifact(blob, `${fileStem(doc.name)}${PROJECT_EXTENSION}`)
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "The project couldn’t be saved.", error: true })
    } finally {
      setSaving(false)
    }
  }

  // Space, arrows, S, Delete, and Ctrl/⌘ Z (Shift Z, Y) anywhere in the editor; nothing else with Ctrl, so the
  // app's Ctrl K and Ctrl B keep working. Typing in a field, and buttons' own Space, are left alone.
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || isTyping(event.target)) return
      if (document.querySelector("[role=dialog][aria-modal=true]")) return
      const key = event.key.toLowerCase()
      if (key === "?" && !event.ctrlKey && !event.metaKey) { event.preventDefault(); setShowShortcuts(true); return }
      if (event.ctrlKey || event.metaKey) {
        if (key === "z" && !event.shiftKey) { event.preventDefault(); undo() }
        else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo() }
        return
      }
      const onButton = event.target instanceof HTMLButtonElement || (event.target instanceof HTMLElement && event.target.closest("[role=slider],[role=switch],a"))
      if (key === " " && !onButton) { event.preventDefault(); togglePlay() }
      else if (key === "arrowleft" || key === "arrowright") { event.preventDefault(); seek(playhead + (key === "arrowleft" ? -1 : 1) * (event.shiftKey ? 5 : 1)) }
      else if (key === "s" && !event.shiftKey) {
        event.preventDefault()
        commit((current) => {
          const clip = selectedClip ? findClip(current, selectedClip) : undefined
          if (clip && playhead > clip.start && playhead < clip.start + clip.duration) return splitClip(current, clip.id, playhead).doc
          return splitAt(current, playhead)
        })
      } else if ((key === "delete" || key === "backspace") && selectedClip) {
        event.preventDefault()
        commit((current) => (event.shiftKey ? rippleDelete(current, selectedClip) : deleteClip(current, selectedClip)))
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [undo, redo, togglePlay, seek, commit, playhead, selectedClip])

  // 40px+ touch targets (h-11: the root font size is 15px) while the editor is stacked (phones, tablets); 32 px once the panels sit side by side.
  const tool = barButton("ghost")
  const newEpisode = () => { if (!doc.clips.length || window.confirm("Start a new episode? The current one is replaced (save it as a project first to keep it).")) editor.newEpisode() }
  const loading = Object.values(editor.media).filter((state) => state.status === "loading")
  const openExport = () => {
    setOutputTab("export")
    // Stacked, the panel is further down the page.
    if (stacked) requestAnimationFrame(() => document.getElementById("pe-output-tab-export")?.scrollIntoView({ block: "start", behavior: "smooth" }))
  }

  // Side by side, undo and redo sit by the title; stacked, on a row of their own so the title keeps its room.
  const history = (
    <span className="flex items-center gap-0.5" role="toolbar" aria-label="History">
      <button type="button" className={tool} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={tool} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
    </span>
  )

  const topBar = (
    <>
      {/* Tells the page whether the editor is stacked (the @4xl container query), to place the timeline. */}
      <span ref={probe} className="pointer-events-none absolute hidden size-px @4xl:block" aria-hidden="true" />
      <EditorTopBar icon={Mic} title={title}
        subtitle={<span title={doc.name} data-testid="document-summary">{doc.name} · {formatTime(editor.duration)} · {doc.clips.length} clip{doc.clips.length === 1 ? "" : "s"}</span>}
        start={stacked ? undefined : history}
        center={stacked ? history : undefined}
        end={(
          <span className="flex items-center gap-0.5" role="toolbar" aria-label="Project">
            <SaveStatus state={editor.saveState} />
            {/* Side by side: the project's actions as icons. Stacked: in the More menu, to keep one row. */}
            <span className="hidden items-center gap-0.5 @4xl:flex">
              <button type="button" className={tool} onClick={() => setShowShortcuts(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" aria-haspopup="dialog" aria-keyshortcuts="Shift+?" data-testid="open-shortcuts"><Keyboard className="size-3.5" aria-hidden="true" /></button>
              <BarDivider />
              <button type="button" className={tool} onClick={newEpisode} title="Start a new episode" aria-label="New episode"><FilePlus2 className="size-3.5" aria-hidden="true" /></button>
              <button type="button" className={tool} onClick={() => projectInput.current?.click()} disabled={editor.task !== null} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /></button>
            </span>
            <MenuButton className="@4xl:hidden" buttonClassName={tool} label="More" menuLabel="Project" align="end" icon={<Ellipsis className="size-4" aria-hidden="true" />}>
              {(close) => (
                <>
                  <MenuItem icon={<FilePlus2 />} label="New episode" onSelect={() => { close(); newEpisode() }} />
                  <MenuItem icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={editor.task !== null} onSelect={() => { close(); projectInput.current?.click() }} />
                  <MenuItem icon={<Keyboard />} label="Keyboard shortcuts" hint="?" onSelect={() => { close(); setShowShortcuts(true) }} />
                </>
              )}
            </MenuButton>
            <button type="button" className={tool} onClick={() => void saveProject()} disabled={saving || loading.length > 0} title={`Save as a project file (${PROJECT_EXTENSION}) with its recordings`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /></button>
            <ExportButton onOpen={openExport} />
          </span>
        )} />

      {editor.task && (
        <div className="flex shrink-0 items-center gap-3 border-b border-border bg-foreground/[0.03] px-4 py-2" aria-live="polite" data-testid="task">
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex justify-between gap-3 text-[12px]"><span className="truncate" data-testid="task-stage">{editor.task.stage}</span><span className="tabular-nums text-muted-foreground">{Math.round(editor.task.progress * 100)}%</span></p>
            <ProgressBar value={editor.task.progress} label={editor.task.label} />
          </div>
          <button type="button" onClick={editor.task.cancel} className="h-11 shrink-0 rounded-lg bg-foreground/[0.05] px-3 text-[12px] font-medium outline-none hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8">Cancel</button>
        </div>
      )}

      {editor.notice && (
        <div className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[12px] leading-5", editor.notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-foreground/[0.03] text-muted-foreground")} role={editor.notice.error ? "alert" : "status"} data-testid="notice">
          <span className="min-w-0 flex-1">{editor.notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={() => setNotice(null)}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}
    </>
  )

  const timelineArea = (
    <div className="flex min-w-0 shrink-0 flex-col border-t border-border" data-testid="timeline-area">
      {/* Transport, editing and timeline zoom: one row at every width (the zoom slider and stop give way first). */}
      <div className="flex shrink-0 items-center gap-0.5 border-b border-border px-2 py-1" role="toolbar" aria-label="Editor tools">
        <button type="button" className={tool} onClick={() => seek(0)} aria-label="Go to start" title="Go to start"><SkipBack className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-30 @4xl:size-8" onClick={togglePlay} disabled={!doc.clips.length} aria-label={editor.playing ? "Pause" : "Play"} title="Play or pause (Space)" aria-keyshortcuts="Space" data-testid="play">
          {editor.playing ? <Pause className="size-3.5" fill="currentColor" aria-hidden="true" /> : <Play className="ml-0.5 size-3.5" fill="currentColor" aria-hidden="true" />}
        </button>
        <button type="button" className={cn(tool, "hidden @md:flex")} onClick={editor.stop} disabled={!editor.playing} aria-label="Stop" title="Stop"><Square className="size-3.5" aria-hidden="true" /></button>
        <span className="shrink-0 px-2 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums" data-testid="time"><span className="text-foreground">{formatTime(playhead, { tenths: true })}</span><span className="hidden @lg:inline"> / {formatTime(editor.duration, { tenths: true })}</span></span>
        <BarDivider />
        <button type="button" className={tool} aria-label="Split at playhead" title="Split at the playhead (S)" aria-keyshortcuts="S" disabled={!doc.clips.length}
          onClick={() => commit((current) => (selectedClip ? splitClip(current, selectedClip, playhead).doc : splitAt(current, playhead)))}>
          <Scissors className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline" aria-hidden="true">Split</span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <ZoomControl
            className="hidden @md:flex"
            zoom={zoom}
            range={ZOOM_RANGE}
            onZoom={(value) => timeline.current?.zoomTo(value)}
            onFit={() => timeline.current?.fit()}
            fit={<Maximize2 className="size-3.5" aria-hidden="true" />}
            fitLabel="Fit the episode"
            buttonClassName={tool}
          />
          {/* Phone width: pinch zooms, and Fit stays. */}
          <button type="button" className={cn(tool, "@md:hidden")} onClick={() => timeline.current?.fit()} aria-label="Fit the episode" title="Fit the episode"><Maximize2 className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={tool} onClick={() => setSnapping((on) => !on)} aria-pressed={snapping} aria-label="Snapping" title="Snap to clip edges, chapters and the playhead"><Magnet className="size-3.5" aria-hidden="true" /></button>
        </div>
      </div>
      <div className="h-[46svh] min-h-[260px] @4xl:h-[clamp(240px,36svh,420px)]">
        <Timeline
          ref={timeline}
          editor={editor}
          doc={doc}
          zoom={zoom}
          setZoom={setZoom}
          snapping={snapping}
          onAddAudio={(trackId) => chooseAudio(trackId)}
          onDropFiles={(files, trackId, at) => void importAudio(files, trackId, at)}
          onAddTrack={addTrackOf}
        />
      </div>
    </div>
  )

  return (
    <div
      className="@container h-full min-h-0 overflow-y-auto @4xl:overflow-hidden"
      data-testid="podcast-editor"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => {
        const files = [...event.dataTransfer.files]
        if (!files.length) return
        event.preventDefault()
        const project = files.find((file) => file.name.toLowerCase().endsWith(PROJECT_EXTENSION))
        if (project) void editor.openProject(project)
        else void importAudio(files, editor.selectedTrack ?? doc.tracks[0].id)
      }}
    >
      <input ref={audioInput} type="file" accept={AUDIO_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Choose audio to add"
        onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void importAudio(files, target.current.trackId, target.current.at) }} />
      <input ref={projectInput} type="file" accept={PROJECT_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void editor.openProject(file) }} />

      <EditorFrame topBar={topBar} className="h-auto min-h-full @4xl:h-full" layoutId="podcast-editor" fullscreenKey={false} leftLabel="Edit" rightLabel="Publish"
        left={(
          <TabbedPanel label="Edit" idBase="pe-edit" tabs={EDIT_TABS} value={editTab} onChange={setEditTab}>
            {editTab === "clip" && <ClipPanel editor={editor} doc={doc} />}
            {editTab === "episode" && <EpisodePanel editor={editor} doc={doc} />}
            {editTab === "chapters" && <ChaptersPanel editor={editor} doc={doc} />}
          </TabbedPanel>
        )}
        right={(
          <TabbedPanel label="Publish" idBase="pe-output" tabs={OUTPUT_TABS} value={outputTab} onChange={setOutputTab}>
            {outputTab === "transcript" && <TranscriptPanel editor={editor} doc={doc} />}
            {outputTab === "export" && <ExportPanel editor={editor} doc={doc} />}
            {outputTab === "audiogram" && <AudiogramPanel editor={editor} doc={doc} />}
          </TabbedPanel>
        )}
        below={stacked ? undefined : timelineArea}>
        <CanvasArea label="Episode" className="min-h-[240px] flex-none @4xl:min-h-[200px] @4xl:flex-1">
          <EpisodeStage editor={editor} doc={doc} onAddAudio={() => chooseAudio(editor.selectedTrack ?? doc.tracks[0].id)} />
        </CanvasArea>
        {stacked && timelineArea}
      </EditorFrame>

      {showShortcuts && (
        <Dialog title="Keyboard shortcuts" icon={<Keyboard />} onClose={() => setShowShortcuts(false)} testId="shortcuts-dialog">
          <div className="space-y-4">
            <p className="text-[11px] leading-4 text-muted-foreground">Shortcuts don’t act while you type in a field. Ctrl is ⌘ on a Mac.</p>
            <Shortcuts />
          </div>
        </Dialog>
      )}
      {loading.length > 0 && <p className="sr-only" role="status">Reading {loading.length} recording{loading.length === 1 ? "" : "s"}</p>}
      <span className="hidden" data-testid="duration" data-seconds={onGrid(editor.duration).toFixed(4)} />
    </div>
  )
}

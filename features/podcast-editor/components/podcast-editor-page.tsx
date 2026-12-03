"use client"

import * as React from "react"
import {
  FilePlus2, FolderOpen, LoaderCircle, LockKeyhole, Magnet, Maximize2, Pause, Play, Redo2, Save, Scissors, SkipBack, Square, Undo2, X, ZoomIn, ZoomOut,
} from "lucide-react"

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
import { ChaptersPanel, ClipPanel, EpisodePanel } from "./edit-panels"
import { AudiogramPanel, ExportPanel } from "./output-panels"
import { Timeline, type TimelineHandle } from "./timeline"
import { TranscriptPanel } from "./transcript-panel"
import { ProgressBar } from "./ui"

const AUDIO_ACCEPT = "audio/*,video/mp4,video/webm,video/quicktime,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm,.mp4,.mov"
const PROJECT_ACCEPT = `${PROJECT_EXTENSION},application/zip`

const TABS = [
  { id: "clip", label: "Clip" },
  { id: "episode", label: "Episode" },
  { id: "chapters", label: "Chapters" },
  { id: "transcript", label: "Transcript" },
  { id: "export", label: "Export" },
  { id: "audiogram", label: "Audiogram" },
] as const
type Tab = (typeof TABS)[number]["id"]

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
  return <span className={cn("hidden truncate text-[11px] @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
}

function Workspace({ editor, doc, title }: { editor: PodcastEditor; doc: PodcastDocument; title: string }) {
  const [tab, setTab] = React.useState<Tab>("clip")
  const [zoom, setZoom] = React.useState(20)
  const [snapping, setSnapping] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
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

  // 40px+ touch targets (h-11: the root font size is 15px) while the editor is stacked (phones, tablets); compact once the panels sit side by side.
  const tool = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 @4xl:h-8 @4xl:min-w-0 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
  const loading = Object.values(editor.media).filter((state) => state.status === "loading")
  const ids = React.useId()

  // Arrow keys, Home and End move between the panel tabs (and not the playhead) while a tab has the focus.
  function onTabKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((item) => item.id === tab)
    const moves: Record<string, number> = { ArrowLeft: index - 1, ArrowUp: index - 1, ArrowRight: index + 1, ArrowDown: index + 1, Home: 0, End: TABS.length - 1 }
    const next = moves[event.key]
    if (next === undefined) return
    event.preventDefault()
    const item = TABS[(next + TABS.length) % TABS.length]
    setTab(item.id)
    document.getElementById(`${ids}-tab-${item.id}`)?.focus()
  }

  return (
    <div
      className="@container flex h-full min-h-0 flex-col"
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

      <header className="flex min-h-12 items-center gap-3 border-b border-border py-2 pr-4 pl-4 md:pr-[196px]">
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">{title}</h1>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="document-summary">{doc.name} · {formatTime(editor.duration)} · {doc.clips.length} clip{doc.clips.length === 1 ? "" : "s"}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-1 rounded-full border border-border bg-card/60 px-2 py-0.5 text-[10px] text-muted-foreground @3xl:flex"><LockKeyhole className="size-3 text-primary" aria-hidden="true" /> Stays on this device</span>
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5" role="toolbar" aria-label="Editor tools">
        <button type="button" className={tool} onClick={() => seek(0)} aria-label="Go to start" title="Go to start"><SkipBack className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={cn(tool, "text-foreground")} onClick={togglePlay} disabled={!doc.clips.length} aria-label={editor.playing ? "Pause" : "Play"} title="Play or pause (Space)" aria-keyshortcuts="Space" data-testid="play">
          {editor.playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
        </button>
        <button type="button" className={tool} onClick={editor.stop} disabled={!editor.playing} aria-label="Stop" title="Stop"><Square className="size-3.5" aria-hidden="true" /></button>
        <span className="min-w-16 px-1 font-mono text-[11px] tabular-nums" data-testid="time">{formatTime(playhead, { tenths: true })}</span>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <button type="button" className={tool} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} aria-label="Split at playhead" title="Split at the playhead (S)" aria-keyshortcuts="S" disabled={!doc.clips.length}
          onClick={() => commit((current) => (selectedClip ? splitClip(current, selectedClip, playhead).doc : splitAt(current, playhead)))}>
          <Scissors className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline">Split</span>
        </button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <button type="button" className={tool} onClick={() => timeline.current?.zoomBy(1 / 1.5)} aria-label="Zoom out" title="Zoom out"><ZoomOut className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} onClick={() => timeline.current?.zoomBy(1.5)} aria-label="Zoom in" title="Zoom in"><ZoomIn className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={tool} onClick={() => timeline.current?.fit()} aria-label="Fit the episode" title="Fit the episode"><Maximize2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={cn(tool, snapping && "text-foreground")} onClick={() => setSnapping((on) => !on)} aria-pressed={snapping} aria-label="Snapping" title="Snap to clip edges, chapters and the playhead"><Magnet className="size-3.5" aria-hidden="true" /></button>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className={tool} onClick={() => { if (!doc.clips.length || window.confirm("Start a new episode? The current one is replaced (save it as a project first to keep it).")) editor.newEpisode() }} title="Start a new episode" aria-label="New episode"><FilePlus2 className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">New</span></button>
          <button type="button" className={tool} onClick={() => projectInput.current?.click()} disabled={editor.task !== null} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Open</span></button>
          <button type="button" className={tool} onClick={() => void saveProject()} disabled={saving || loading.length > 0} title={`Save as a project file (${PROJECT_EXTENSION})`} aria-label="Save project"><Save className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Save project</span></button>
        </div>
      </div>

      {editor.task && (
        <div className="flex items-center gap-3 border-b border-border bg-primary/[0.04] px-4 py-2" aria-live="polite" data-testid="task">
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex justify-between gap-3 text-[11px]"><span className="truncate" data-testid="task-stage">{editor.task.stage}</span><span className="tabular-nums text-muted-foreground">{Math.round(editor.task.progress * 100)}%</span></p>
            <ProgressBar value={editor.task.progress} label={editor.task.label} />
          </div>
          <button type="button" onClick={editor.task.cancel} className="h-11 shrink-0 rounded-lg border border-border px-2.5 text-[11px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7">Cancel</button>
        </div>
      )}

      {editor.notice && (
        <div className={cn("flex items-start gap-2 border-b px-4 py-2 text-[11px]", editor.notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={editor.notice.error ? "alert" : "status"} data-testid="notice">
          <span className="min-w-0 flex-1">{editor.notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={() => setNotice(null)}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
        <div className="h-[46svh] min-h-[260px] shrink-0 border-b border-border @4xl:h-auto @4xl:min-h-0 @4xl:min-w-0 @4xl:flex-1 @4xl:shrink @4xl:border-b-0">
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
        <aside className="flex min-h-0 flex-1 flex-col bg-card/40 @4xl:w-[340px] @4xl:flex-none @4xl:border-l @4xl:border-border" aria-label="Episode tools">
          <div className="flex shrink-0 flex-wrap gap-0.5 border-b border-border px-2 py-1.5" role="tablist" aria-label="Panels" onKeyDown={onTabKey}>
            {TABS.map((item) => (
              <button key={item.id} type="button" role="tab" id={`${ids}-tab-${item.id}`} aria-controls={`${ids}-panel`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)}
                className={cn("h-11 min-w-11 shrink-0 rounded-lg px-2.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7 @4xl:min-w-0 @4xl:px-2", tab === item.id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {item.label}
              </button>
            ))}
          </div>
          {/* The shared segmented choices get 40px+ targets here too while the editor is stacked. */}
          <div className="min-h-0 flex-1 overflow-y-auto [&_fieldset_button]:min-h-11 @4xl:[&_fieldset_button]:min-h-9" role="tabpanel" id={`${ids}-panel`} aria-labelledby={`${ids}-tab-${tab}`}>
            {tab === "clip" && <ClipPanel editor={editor} doc={doc} />}
            {tab === "episode" && <EpisodePanel editor={editor} doc={doc} />}
            {tab === "chapters" && <ChaptersPanel editor={editor} doc={doc} />}
            {tab === "transcript" && <TranscriptPanel editor={editor} doc={doc} />}
            {tab === "export" && <ExportPanel editor={editor} doc={doc} />}
            {tab === "audiogram" && <AudiogramPanel editor={editor} doc={doc} />}
          </div>
        </aside>
      </div>
      {loading.length > 0 && <p className="sr-only" role="status">Reading {loading.length} recording{loading.length === 1 ? "" : "s"}</p>}
      <span className="hidden" data-testid="duration" data-seconds={onGrid(editor.duration).toFixed(4)} />
    </div>
  )
}

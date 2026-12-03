"use client"

import * as React from "react"
import { Download, FilePlus2, FolderOpen, LoaderCircle, LockKeyhole, Redo2, Save, Undo2, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import type { LaunchProject, MediaAsset, SceneKind } from "@/lib/motion/project"
import { totalDuration } from "@/lib/motion/timing"
import { cn } from "@/lib/utils"

import { useMotionEditor, type SaveState } from "../hooks/use-motion-editor"
import type { MotionPlayer } from "../lib/player"
import { launchAutosave, packProject, unpackProject } from "../lib/storage"
import { parseLaunch, PROJECT_EXTENSION } from "../model/parse"
import { createLaunchProject, newScene } from "../model/templates"
import { ExportDialog } from "./export-dialog"
import { LaunchInspector, type Tab } from "./launch-inspector"
import styles from "./product-video.module.css"
import { Stage } from "./stage"
import { SceneTimeline } from "./timeline"
import { clock, isTyping, toolButton } from "./ui"

type Notice = { text: string; error?: boolean }

export function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved on this device", failed: "Couldn’t autosave", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return <span className={cn("hidden truncate text-[11px] @lg:inline", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="save-status" data-state={state}>{text}</span>
}

export function Loading({ label }: { label: string }) {
  return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> {label}</div>
}

export function NoticeBar({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  return (
    <div className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[11px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={notice.error ? "alert" : "status"} data-testid="editor-notice">
      <span className="min-w-0 flex-1">{notice.text}</span>
      <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={onDismiss}><X className="size-3" aria-hidden="true" /></button>
    </div>
  )
}

const createDefault = () => createLaunchProject("keynote")

export function LaunchVideoPage({ route }: { route: WorkspaceRoute }) {
  const editor = useMotionEditor<LaunchProject>(launchAutosave, createDefault)
  if (!editor.doc) return <Loading label="Opening Launch Video…" />
  return <Workspace editor={editor} doc={editor.doc} route={route} />
}

function Workspace({ editor, doc, route }: { editor: ReturnType<typeof useMotionEditor<LaunchProject>>; doc: LaunchProject; route: WorkspaceRoute }) {
  const [player, setPlayer] = React.useState<MotionPlayer | null>(null)
  const [selected, setSelected] = React.useState<string | null>(doc.scenes[0]?.id ?? null)
  const [tab, setTab] = React.useState<Tab>("scene")
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [exporting, setExporting] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)
  const projectInput = React.useRef<HTMLInputElement>(null)
  const musicInput = React.useRef<HTMLInputElement>(null)
  const { commit, undo, redo, library } = editor
  const length = totalDuration(doc.scenes, doc.transitionLength)
  const selectedId = doc.scenes.some((scene) => scene.id === selected) ? selected : doc.scenes[0]?.id ?? null

  const addMedia = React.useCallback(async (file: File, kinds: MediaAsset["kind"][]) => {
    try {
      const asset = await library.add(file, kinds)
      commit((current) => ({ ...current, media: { ...current.media, [asset.id]: asset } }))
      return asset
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That file couldn’t be added.", error: true })
      return null
    }
  }, [library, commit])

  async function addMusic(file: File) {
    const asset = await addMedia(file, ["audio"])
    if (!asset) return
    commit((current) => ({ ...current, media: { ...current.media, [asset.id]: asset }, music: { assetId: asset.id, name: asset.name, offset: 0, volume: 0.8, fadeIn: 0.5, fadeOut: 2 } }))
    setTab("music")
  }

  function addScene(kind: SceneKind) {
    const index = Math.max(-1, doc.scenes.findIndex((scene) => scene.id === selectedId))
    const scene = newScene(kind)
    commit((current) => ({ ...current, scenes: [...current.scenes.slice(0, index + 1), scene, ...current.scenes.slice(index + 1)] }))
    setSelected(scene.id)
    setTab("scene")
  }

  async function openProject(file: File) {
    player?.pause()
    setBusy("Opening the project")
    try {
      const { doc: opened, blobs } = await unpackProject(file, parseLaunch)
      await editor.start(opened, blobs)
      setSelected(opened.scenes[0]?.id ?? null)
      setNotice({ text: `Opened “${file.name}”.` })
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That project couldn’t be opened.", error: true })
    } finally {
      setBusy(null)
    }
  }

  async function saveProject() {
    setBusy("Saving the project")
    try {
      const blob = await packProject(doc, library.all())
      downloadPdfArtifact(blob, `${doc.name.trim().replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "-").toLowerCase() || "launch-video"}${PROJECT_EXTENSION}`)
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "The project couldn’t be saved.", error: true })
    } finally {
      setBusy(null)
    }
  }

  function newProject() {
    if (!window.confirm("Start a new launch video? This one is replaced (save a project file first to keep it).")) return
    player?.pause()
    const fresh = createLaunchProject(doc.template, doc.aspect)
    void editor.start(fresh)
    setSelected(fresh.scenes[0]?.id ?? null)
    setNotice(null)
  }

  React.useEffect(() => {
    if (exporting) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTyping(event.target)) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (mod && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return }
      if (event.key === " " && !(event.target instanceof HTMLButtonElement) && !(event.target instanceof HTMLAnchorElement)) { event.preventDefault(); player?.toggle(); return }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId && doc.scenes.length > 1 && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        const index = doc.scenes.findIndex((scene) => scene.id === selectedId)
        commit((current) => ({ ...current, scenes: current.scenes.filter((scene) => scene.id !== selectedId) }))
        setSelected(doc.scenes[index + 1]?.id ?? doc.scenes[index - 1]?.id ?? null)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [player, undo, redo, commit, selectedId, doc.scenes, exporting])

  const onDrop = (event: React.DragEvent) => {
    const file = event.dataTransfer.files[0]
    if (!file) return
    event.preventDefault()
    if (file.name.toLowerCase().endsWith(PROJECT_EXTENSION)) void openProject(file)
    else if (file.type.startsWith("audio/")) void addMusic(file)
    else {
      // A picture or clip dropped anywhere goes into the selected feature scene (or the first one).
      const target = doc.scenes.find((scene) => scene.id === selectedId && scene.kind === "feature") ?? doc.scenes.find((scene) => scene.kind === "feature")
      void addMedia(file, ["image", "video"]).then((asset) => {
        if (!asset) return
        if (target) {
          commit((current) => ({ ...current, scenes: current.scenes.map((scene) => (scene.id === target.id ? { ...scene, mediaId: asset.id } : scene)) }))
          setSelected(target.id)
        } else setNotice({ text: "Add a Feature scene to show screenshots and clips." })
      })
    }
  }

  const onPlayer = React.useCallback((next: MotionPlayer | null) => setPlayer(next), [])

  return (
    <div className={cn(styles.root, "@container flex h-full min-h-0 flex-col overflow-y-auto @4xl:overflow-hidden")} data-testid="launch-video"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }} onDrop={onDrop}>
      <input ref={projectInput} type="file" accept={`${PROJECT_EXTENSION},application/zip`} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open" data-testid="project-input"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />
      <input ref={musicInput} type="file" accept="audio/*" className="sr-only" tabIndex={-1} aria-label="Choose a music file" data-testid="music-input"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void addMusic(file) }} />

      <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border py-2 pr-4 pl-4 md:pr-[196px]">
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">{route.title}</h1>
        <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="document-summary">{doc.name} · {doc.aspect} · {doc.scenes.length} scenes · {clock(length)}</span>
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <SaveStatus state={editor.saveState} />
          <span className="hidden items-center gap-1 rounded-full border border-border bg-card/60 px-2 py-0.5 text-[11px] text-muted-foreground @3xl:flex"><LockKeyhole className="size-3 text-primary" aria-hidden="true" /> Stays on this device</span>
        </span>
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1.5" role="toolbar" aria-label="Editor tools">
        <button type="button" className={toolButton} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo"><Undo2 className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={toolButton} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo"><Redo2 className="size-3.5" aria-hidden="true" /></button>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className={toolButton} onClick={newProject} title="Start a new video" aria-label="New project"><FilePlus2 className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">New</span></button>
          <button type="button" className={toolButton} onClick={() => projectInput.current?.click()} disabled={Boolean(busy)} title={`Open a project file (${PROJECT_EXTENSION})`} aria-label="Open project"><FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Open</span></button>
          <button type="button" className={toolButton} onClick={() => void saveProject()} disabled={Boolean(busy)} title={`Save as a project file (${PROJECT_EXTENSION}) with its media`} aria-label="Save project" data-testid="save-project"><Save className="size-3.5" aria-hidden="true" /><span className="hidden @4xl:inline">Save project</span></button>
          <ActionButton size="sm" className="ml-1" contentClassName="h-11 @4xl:h-8" onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog" data-testid="export"><Download className="size-3.5" aria-hidden="true" /> Export</ActionButton>
        </div>
      </div>

      {notice && <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />}

      {busy ? (
        <div className="flex min-h-[320px] flex-1 items-center justify-center gap-2 p-6 text-sm" role="status" aria-live="polite"><LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" /> {busy}…</div>
      ) : (
        <div className={cn(styles.workspace, "grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[minmax(0,1fr)_300px] @4xl:grid-rows-[minmax(260px,1fr)_auto] @6xl:grid-cols-[minmax(0,1fr)_336px]")} data-testid="workspace">
          <div className={cn(styles.workspacePreview, "order-1 flex h-[min(52svh,440px)] min-w-0 flex-col @4xl:order-none @4xl:col-start-1 @4xl:row-start-1 @4xl:h-auto @4xl:min-h-0")}>
            <Stage doc={doc} library={library} onPlayer={onPlayer} />
          </div>
          <aside className={cn(styles.workspaceInspector, "order-3 min-h-0 border-t border-border bg-card/40 @4xl:order-none @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l")} aria-label="Properties">
            <LaunchInspector doc={doc} tab={tab} onTab={setTab} selected={selectedId} onSelect={setSelected} commit={commit} addMedia={addMedia} onPickMusic={() => musicInput.current?.click()} />
          </aside>
          <div className={cn(styles.workspaceTimeline, "order-2 min-w-0 @4xl:order-none @4xl:col-start-1 @4xl:row-start-2")}>
            <SceneTimeline doc={doc} player={player} selected={selectedId} onSelect={(id) => { setSelected(id); setTab("scene") }}
              onResize={(id, duration) => commit((current) => ({ ...current, scenes: current.scenes.map((scene) => (scene.id === id ? { ...scene, duration } : scene)) }), `duration-${id}`)}
              onAddScene={addScene} onAddMusic={() => musicInput.current?.click()} />
          </div>
        </div>
      )}

      {exporting && <ExportDialog doc={doc} library={library} onClose={() => setExporting(false)} />}
    </div>
  )
}

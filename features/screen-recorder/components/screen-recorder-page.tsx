"use client"

import * as React from "react"
import { Check, Download, Ellipsis, FilePlus2, FolderOpen, Keyboard, Library, LoaderCircle, LockKeyhole, Monitor, MonitorPlay, RectangleHorizontal, Redo2, Save, Undo2, X } from "lucide-react"

import { MenuButton, MenuDivider, MenuItem } from "@/components/media-tools/menu"
import { BarDivider, barButton, CanvasArea, EditorFrame, EditorTopBar } from "@/components/studio-editor/kit"
import { toggleEditorFullscreen } from "@/components/studio-editor/layout"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { overlayOpen } from "@/lib/editing/overlay"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import { clamp, createProject, defaultStick, fileStem, makeId, PROJECT_EXTENSION, type Annotation, type Aspect, type Resolution, type ScreenProject } from "../model/project"
import { addCut, freeSlot, programDuration, segments, setSpeed } from "../model/timeline"
import { clipAt, clipsOf, hasClips, isTake, placeClips, trimTake, updateClip } from "../model/takes"
import { DEFAULT_ZOOM_SCALE, defaultRamp } from "../model/zoom"
import { makeClick, sortClicks } from "../model/cursor"
import { suggestZooms, toZoomRegion } from "../model/suggest"
import { useScreenEditor, type SaveState, type ScreenEditor } from "../hooks/use-screen-editor"
import { readActivity, readClicks } from "../lib/jobs"
import { newClicks, toClickMarks } from "../model/click-finder"
import { lookOf, sourceRect } from "../model/look"
import { DEFAULT_WALLPAPER, outputSize } from "../model/layout"
import { wallpaper, wallpaperUrl } from "@/lib/graphics/wallpapers"
import { packProject, unpackProject } from "../lib/project-file"
import type { ScreenPlayer } from "../lib/player"
import { ExportDialog } from "./export-dialog"
import { ShortcutsDialog } from "./shortcuts-dialog"
import { useShortcuts } from "../hooks/use-shortcuts"
import { actionFor, ariaShortcut, formatBinding, SHORTCUT_ACTIONS } from "../lib/shortcuts"
import { AddMenu, addTitle } from "./full-video"
import { RecordingsDialog } from "./recordings"
import { Inspector, removeItem } from "./inspector"
import { LookPanel } from "./look-panel"
import { PlayerContext } from "./player-context"
import { RecordView } from "./record-view"
import { Stage } from "./stage"
import { Timeline, type TimelineActions } from "./timeline"
import { clock, isTyping, menuItemClass, ProgressBar, toolButton } from "./ui"
import styles from "./screen-recorder.module.css"
import { plural } from "@/lib/text/count"

type Notice = { text: string; error?: boolean }

/** Under the title, after the summary: a small dot and a word, green once the work is saved in this browser. */
function SaveStatus({ state }: { state: SaveState }) {
  const text = { idle: "", saving: "Saving…", saved: "Saved", failed: "Couldn’t autosave", off: "Autosave off" }[state]
  const title = { idle: "", saving: "Saving on this device…", saved: "Saved on this device", failed: "Couldn’t autosave on this device", off: "Autosave is off in Settings" }[state]
  if (!text) return null
  return (
    <span className={cn("hidden shrink-0 items-center gap-1 whitespace-nowrap @lg:inline-flex", state === "failed" ? "text-destructive" : "text-muted-foreground")} role="status" title={title} data-testid="save-status" data-state={state}>
      <span className={cn("size-1.5 rounded-full", state === "saved" ? "bg-emerald-500" : state === "failed" ? "bg-destructive" : "bg-muted-foreground/50", state === "saving" && "animate-pulse")} aria-hidden="true" />
      {text}
    </span>
  )
}

/** Width over height of the finished video. */

function outputRatio(doc: ScreenProject) {
  const size = outputSize(doc.style, 1080)
  return size.width / size.height
}

/** Stacked, the editor grows with its content and the page scrolls; side by side, it fills the screen. */
const FRAME_CLASS = "h-auto min-h-full @4xl:h-full"

const ASPECTS: [Aspect, string][] = [["16:9", "Landscape"], ["9:16", "Vertical"], ["1:1", "Square"], ["4:3", "Classic"]]
const RESOLUTIONS: Resolution[] = [720, 1080, 1440, 2160]
const resolutionName = (value: Resolution) => (value === 2160 ? "4K" : `${value}p`)

/** Behind the record card: the project's wallpaper, softened, so the empty canvas already looks like a video. */
function RecordBackdrop({ doc }: { doc: ScreenProject }) {
  const background = doc.style.background
  const paper = wallpaper(background.kind === "wallpaper" ? background.id : DEFAULT_WALLPAPER)
  const url = wallpaperUrl(paper) ?? wallpaperUrl(wallpaper(DEFAULT_WALLPAPER))
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ background: paper.base }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a decorative local wallpaper */}
      {url && <img src={url} alt="" decoding="async" draggable={false} className="size-full object-cover opacity-90" />}
      <div className="absolute inset-0 bg-background/35 dark:bg-background/45" />
    </div>
  )
}

/** Whether the editor is stacked: a probe element that only shows from the @4xl container width up. */
function useStacked() {
  const [stacked, setStacked] = React.useState(false)
  const observer = React.useRef<ResizeObserver | null>(null)
  const probe = React.useCallback((element: HTMLSpanElement | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!element) return
    const check = () => setStacked(element.offsetWidth === 0)
    check()
    observer.current = new ResizeObserver(check)
    observer.current.observe(element)
  }, [])
  return { probe, stacked }
}

/** The page's shortcuts; the timeline handles its own zoom keys. */
const EDITOR_ACTIONS = SHORTCUT_ACTIONS.filter((action) => !action.startsWith("timeline"))

export function ScreenRecorderPage({ route }: { route: WorkspaceRoute }) {
  const editor = useScreenEditor()
  if (!editor.doc) {
    return <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Opening the recorder…</div>
  }
  return <Workspace editor={editor} doc={editor.doc} route={route} />
}

function Workspace({ editor, doc, route }: { editor: ScreenEditor; doc: ScreenProject; route: WorkspaceRoute }) {
  const [player, setPlayer] = React.useState<ScreenPlayer | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [recording, setRecording] = React.useState<false | "new" | "append">(false)
  const [library, setLibrary] = React.useState(false)
  const [exporting, setExporting] = React.useState(false)
  const [busy, setBusy] = React.useState<{ label: string; value: number } | null>(null)
  const [suggesting, setSuggesting] = React.useState(false)
  const [findingClicks, setFindingClicks] = React.useState(false)
  const [showShortcuts, setShowShortcuts] = React.useState(false)
  const shortcuts = useShortcuts()
  const { probe, stacked } = useStacked()
  // Below @2xl the top bar has no room for the output menus beside the title and Export.
  const { probe: narrowProbe, stacked: narrow } = useStacked()
  const imageInput = React.useRef<HTMLInputElement>(null)
  const videoInput = React.useRef<HTMLInputElement>(null)
  const musicInput = React.useRef<HTMLInputElement>(null)
  const projectInput = React.useRef<HTMLInputElement>(null)
  const { commit, select, undo, redo } = editor
  const latest = React.useRef({ doc, selection: editor.selection })
  React.useEffect(() => { latest.current = { doc: editor.present ?? doc, selection: editor.selection } })
  const onPlayer = React.useCallback((made: ScreenPlayer | null) => setPlayer(made), [])
  const onNotice = React.useCallback((text: string, error?: boolean) => setNotice({ text, error }), [])

  const hasTake = Boolean(doc.sources.screen) || hasClips(doc)

  // Ducking reads the voice's level from the waveforms.
  React.useEffect(() => { player?.setPeaks(editor.peaks) }, [player, editor.peaks])
  const segs = React.useMemo(() => segments(doc), [doc])
  const length = programDuration(segs)

  const actions: TimelineActions = React.useMemo(() => {
    const now = () => player?.getTime() ?? latest.current.doc.trim.start
    const place = (ranges: { id: string; start: number; end: number }[], seconds: number) => {
      const current = latest.current.doc
      return freeSlot(ranges, clamp(now(), current.trim.start, current.trim.end), seconds, current.trim.end)
    }
    const addAnnotation = (make: (range: { id: string; start: number; end: number }) => Annotation) => {
      const slot = place([], 3)
      if (!slot) return onNotice("There’s no room after the playhead. Move it back a little.")
      const item = make({ id: makeId(), ...slot })
      commit((value) => ({ ...value, annotations: [...value.annotations, item] }))
      select({ lane: "annotation", id: item.id })
    }
    return {
      suggesting,
      addZoom: () => {
        const slot = place(latest.current.doc.zooms, 2.5)
        if (!slot) return onNotice("There’s already a zoom here. Move the playhead to a free spot.")
        const zoom = { id: makeId(), ...slot, scale: DEFAULT_ZOOM_SCALE, x: 0.5, y: 0.5, easing: "smooth" as const, ramp: defaultRamp(DEFAULT_ZOOM_SCALE) }
        commit((value) => ({ ...value, zooms: [...value.zooms, zoom].sort((a, b) => a.start - b.start) }))
        select({ lane: "zoom", id: zoom.id })
        player?.pause()
      },
      suggestZooms: () => {
        const current = latest.current.doc
        // With several takes, the take at the playhead is looked through (its times moved to where it sits).
        const take = clipAt(placeClips(clipsOf(current)), now())
        if (!take || !isTake(take)) return onNotice("Move the playhead onto a take to suggest zooms for it.")
        const blob = editor.media.get(take.clip.sources.screen.id)
        if (!blob) return
        const base = hasClips(current) ? take.start : 0
        const range = hasClips(current) ? { start: take.clip.in, end: take.clip.out } : current.trim
        setSuggesting(true)
        readActivity(blob, range.start, range.end).then((read) => {
          const samples = read.map((sample) => ({ ...sample, time: sample.time + base }))
          const found = suggestZooms(samples, { start: range.start + base, end: range.end + base, existing: latest.current.doc.zooms }).map(toZoomRegion)
          if (!found.length) return onNotice("No zooms suggested: nothing on screen changed in a small enough area. Add zooms by hand with Z.")
          commit((value) => ({ ...value, zooms: [...value.zooms, ...found].sort((a, b) => a.start - b.start) }))
          onNotice(`Suggested ${found.length} zoom${found.length === 1 ? "" : "s"} where the picture changed in one area (typing, menus, page loads). It can’t see your cursor, so check each one.`)
        }, (error) => onNotice(error instanceof Error ? error.message : "Couldn’t look through the recording.", true)).finally(() => setSuggesting(false))
      },
      addCut: () => {
        const current = latest.current.doc
        const start = clamp(now(), current.trim.start, current.trim.end)
        const end = Math.min(current.trim.end, start + 2)
        if (end - start < 0.1) return
        commit((value) => ({ ...value, cuts: addCut(value.cuts, start, end) }))
      },
      addSpeed: () => {
        const slot = place(latest.current.doc.speeds, 3)
        if (!slot) return onNotice("This stretch already has a speed. Select it to change it.")
        const id = makeId()
        commit((value) => ({ ...value, speeds: setSpeed(value.speeds, slot.start, slot.end, 2, id) }))
        select({ lane: "speed", id })
      },
      addText: () => addAnnotation((range) => ({ ...range, kind: "text", stick: defaultStick("text"), text: "Your text", x: 0.5, y: 0.14, size: 0.055, color: "#ffffff", bold: true, box: true, animation: "pop" })),
      addArrow: () => addAnnotation((range) => ({ ...range, kind: "arrow", stick: defaultStick("arrow"), x: 0.36, y: 0.32, x2: 0.5, y2: 0.48, color: "#f43f5e", width: 8 })),
      addImage: () => imageInput.current?.click(),
      findingClicks,
      suggestClicks: () => {
        const current = latest.current.doc
        // As with zooms: the take at the playhead is looked through, its times moved to where it sits.
        const take = clipAt(placeClips(clipsOf(current)), now())
        if (!take || !isTake(take)) return onNotice("Move the playhead onto a take to find its clicks.")
        const blob = editor.media.get(take.clip.sources.screen.id)
        if (!blob) return
        const base = hasClips(current) ? take.start : 0
        const range = hasClips(current) ? { start: take.clip.in, end: take.clip.out } : current.trim
        setFindingClicks(true)
        readClicks(blob, range.start, range.end).then((found) => {
          const latestDoc = latest.current.doc
          const shown = sourceRect(lookOf(latestDoc.style).crop, latestDoc.style.inset, 1, 1)
          const marks = toClickMarks(newClicks(found, (latestDoc.clicks ?? []).map((click) => ({ start: click.start - base })), range.start, range.end), shown, base, latestDoc.trim.end)
          if (!marks.length) return onNotice(found.length ? "Every click found is already on the timeline." : "No clicks found: nothing on screen reacted while the pointer rested. Add them by hand with K.")
          commit((value) => ({ ...value, clicks: sortClicks([...(value.clicks ?? []), ...marks]) }))
          onNotice(`Found ${marks.length} click${marks.length === 1 ? "" : "s"} where the screen reacted with the pointer resting. They’re guesses, so play them through and fix any that are off.`)
        }, (error) => onNotice(error instanceof Error ? error.message : "Couldn’t look through the recording.", true)).finally(() => setFindingClicks(false))
      },
      addClick: () => {
        const current = latest.current.doc
        const time = clamp(now(), current.trim.start, current.trim.end)
        if (current.trim.end - time < 0.2) return onNotice("There’s no room for a click at the very end. Move the playhead back a little.")
        const click = makeClick(current.clicks ?? [], time, current.trim.end)
        commit((value) => ({ ...value, clicks: sortClicks([...(value.clicks ?? []), click]) }))
        select({ lane: "click", id: click.id })
        player?.pause()
      },
      hideCamera: () => {
        const slot = place(latest.current.doc.cameraHidden, 3)
        if (!slot) return
        const id = makeId()
        commit((value) => ({ ...value, cameraHidden: [...value.cameraHidden, { id, ...slot }].sort((a, b) => a.start - b.start) }))
        select({ lane: "camera", id })
      },
      splitCamera: () => {
        const slot = place(latest.current.doc.cameraLayouts ?? [], 4)
        if (!slot) return onNotice("This stretch is already split. Select it to change the layout.")
        const id = makeId()
        const layout = latest.current.doc.style.aspect === "9:16" ? "stack" as const : "side" as const
        commit((value) => ({ ...value, cameraLayouts: [...(value.cameraLayouts ?? []), { id, ...slot, layout }].sort((a, b) => a.start - b.start) }))
        select({ lane: "layout", id })
      },
    }
  }, [player, commit, select, editor.media, suggesting, findingClicks, onNotice])

  async function withProgress(label: string, work: (onProgress: (value: number) => void) => Promise<void>) {
    setBusy({ label, value: 0 })
    setNotice(null)
    try {
      await work((value) => setBusy({ label, value }))
      return true
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : `${label} failed.`, error: true })
      return false
    } finally {
      setBusy(null)
    }
  }

  async function importRecording(file: File, append = recording === "append") {
    player?.pause()
    if (await withProgress(append ? "Adding the take" : "Opening the recording", (progress) => editor.importRecording(file, progress, append))) {
      setRecording(false)
      if (append) setNotice({ text: `Added “${file.name}” as the last take.` })
    }
  }

  async function addMusic(file: File) {
    try {
      await editor.addMusic(file)
      setNotice({ text: `“${file.name}” plays under the video. Set its volume, fades and ducking under Music.` })
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "Couldn’t add the music.", error: true })
    }
  }

  const addActions = {
    recordTake: () => { player?.pause(); setRecording("append") },
    addVideo: () => videoInput.current?.click(),
    addTitle: (role: "intro" | "section" | "outro") => {
      player?.pause()
      const made = addTitle(latest.current.doc, role, player?.getTime() ?? 0)
      commit(made.doc)
      select({ lane: "clip", id: made.id })
    },
    addMusic: () => musicInput.current?.click(),
  }

  async function openProject(file: File) {
    player?.pause()
    const ok = await withProgress("Opening the project", async () => {
      const { doc: opened, blobs } = await unpackProject(file)
      editor.start(opened, blobs)
    })
    if (ok) { setRecording(false); setNotice({ text: `Opened “${file.name}”.` }) }
  }

  async function saveProject() {
    await withProgress("Saving the project", async () => {
      const blob = await packProject(doc, editor.media.all())
      downloadPdfArtifact(blob, `${fileStem(doc.name)}${PROJECT_EXTENSION}`)
    })
  }

  async function addImage(file: File) {
    try {
      const asset = await editor.addImage(file)
      const current = latest.current.doc
      const start = clamp(player?.getTime() ?? current.trim.start, current.trim.start, current.trim.end)
      const id = makeId()
      commit((value) => ({ ...value, images: { ...value.images, [asset.id]: asset }, annotations: [...value.annotations, { id, kind: "image", stick: defaultStick("image"), assetId: asset.id, start, end: Math.min(current.trim.end, start + 3), x: 0.8, y: 0.2, width: 0.2 }] }))
      select({ lane: "annotation", id })
    } catch (caught) {
      setNotice({ text: caught instanceof Error ? caught.message : "Couldn’t add the image.", error: true })
    }
  }

  function newProject() {
    if (hasTake && !window.confirm("Start over? The open recording and its edits are replaced (save a project file first to keep them).")) return
    player?.pause()
    editor.start(createProject())
    setNotice(null)
  }

  // Shortcuts (lib/shortcuts.ts, rebindable), anywhere in the editor except while typing in a field.
  React.useEffect(() => {
    if (!hasTake || recording || showShortcuts) return
    function onKeyDown(event: KeyboardEvent) {
      // Not behind Recordings or any other dialog, popover or menu.
      if (exporting || event.defaultPrevented || isTyping(event.target) || overlayOpen(event.target)) return
      const action = actionFor(event, shortcuts, EDITOR_ACTIONS)
      if (!action) return
      if (action === "undo") { event.preventDefault(); undo(); return }
      if (action === "redo") { event.preventDefault(); redo(); return }
      if (action === "openShortcuts") { event.preventDefault(); player?.pause(); setShowShortcuts(true); return }
      if (action === "fullScreen") { event.preventDefault(); toggleEditorFullscreen(); return }
      if (!player) return
      const current = latest.current.doc
      switch (action) {
        case "playPause":
          // Space on a focused button presses the button.
          if (event.key === " " && (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)) return
          event.preventDefault()
          player.toggle()
          break
        case "stepBack":
        case "stepForward":
        case "stepBackSecond":
        case "stepForwardSecond":
          event.preventDefault()
          player.pause()
          player.seek(player.getTime() + (action.startsWith("stepBack") ? -1 : 1) * (action.endsWith("Second") ? 1 : 1 / 30))
          break
        case "goStart": event.preventDefault(); player.seek(current.trim.start); break
        case "goEnd": event.preventDefault(); player.seek(current.trim.end); break
        case "addZoom": event.preventDefault(); actions.addZoom(); break
        case "addCut": event.preventDefault(); actions.addCut(); break
        case "addSpeed": event.preventDefault(); actions.addSpeed(); break
        case "addText": event.preventDefault(); actions.addText(); break
        case "addArrow": event.preventDefault(); actions.addArrow(); break
        case "addClick": event.preventDefault(); actions.addClick(); break
        case "trimStart":
        case "trimEnd": {
          event.preventDefault()
          const time = player.getTime()
          if (hasClips(current)) {
            // With several takes, trimming at the playhead trims the take there.
            const take = clipAt(placeClips(clipsOf(current)), time)
            if (!take || !isTake(take)) break
            const local = time - take.start
            commit(updateClip(current, take.clip.id, (clip) => (clip.kind === "take" ? (action === "trimStart" ? trimTake(clip, local, clip.out) : trimTake(clip, clip.in, local)) : clip)))
            break
          }
          const trim = action === "trimStart" ? { start: Math.min(time, current.trim.end - 0.5), end: current.trim.end } : { start: current.trim.start, end: Math.max(time, current.trim.start + 0.5) }
          commit((value) => ({ ...value, trim }))
          break
        }
        case "deleteSelected": {
          const selection = latest.current.selection
          if (!selection) return
          event.preventDefault()
          commit((value) => removeItem(value, selection.lane, selection.id))
          select(null)
          break
        }
        case "deselect": select(null); break
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [player, actions, undo, redo, select, commit, exporting, hasTake, recording, shortcuts, showShortcuts])

  const onDrop = (event: React.DragEvent) => {
    const file = event.dataTransfer.files[0]
    if (!file) return
    event.preventDefault()
    if (file.name.toLowerCase().endsWith(PROJECT_EXTENSION)) void openProject(file)
    else if (hasTake && /^audio\//.test(file.type)) void addMusic(file)
    else void importRecording(file)
  }

  const showRecorder = !hasTake || recording
  const screen = doc.sources.screen
  const editing = !showRecorder && !busy
  const openShortcuts = () => { player?.pause(); setShowShortcuts(true) }
  const openLibrary = () => { player?.pause(); setLibrary(true) }
  const setStyle = (patch: Partial<ScreenProject["style"]>) => commit((value) => ({ ...value, style: { ...value.style, ...patch } }))

  const summary = screen && !recording
    ? (
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate" title={doc.name} data-testid="document-summary">{doc.name} · {hasClips(doc) ? plural(clipsOf(doc).filter((clip) => clip.kind === "take").length, "take") : `${screen.width} × ${screen.height}`} · {clock(length)}</span>
        {hasTake && <SaveStatus state={editor.saveState} />}
      </span>
    )
    : "Record a demo, polish it and export, on this device"

  // Side by side, the aspect ratio and resolution sit in the middle of the bar; stacked, before Export; on a phone, on a row of their own.
  const outputMenus = (
    <span className="flex items-center gap-0.5" role="group" aria-label="Output">
      <MenuButton buttonClassName={barButton("ghost")} label={`Aspect ratio: ${doc.style.aspect}`} menuLabel="Aspect ratio" icon={<RectangleHorizontal className="size-3.5" aria-hidden="true" />} text={<span aria-hidden="true" className="tabular-nums">{doc.style.aspect}</span>} testId="aspect-menu">
        {(close) => ASPECTS.map(([aspect, name]) => (
          <MenuItem key={aspect} className={menuItemClass} icon={doc.style.aspect === aspect ? <Check /> : <span />} label={`${aspect} ${name}`} hint={doc.style.aspect === aspect ? "Selected" : undefined} onSelect={() => { close(); setStyle({ aspect }) }} />
        ))}
      </MenuButton>
      <BarDivider />
      <MenuButton buttonClassName={barButton("ghost")} label={`Resolution: ${resolutionName(doc.style.resolution)}`} menuLabel="Resolution" icon={<Monitor className="size-3.5" aria-hidden="true" />} text={<span aria-hidden="true" className="tabular-nums">{resolutionName(doc.style.resolution)}</span>} testId="resolution-menu">
        {(close) => RESOLUTIONS.map((resolution) => (
          <MenuItem key={resolution} className={menuItemClass} icon={doc.style.resolution === resolution ? <Check /> : <span />} label={resolutionName(resolution)} hint={doc.style.resolution === resolution ? "Selected" : undefined} onSelect={() => { close(); setStyle({ resolution }) }} />
        ))}
      </MenuButton>
    </span>
  )

  const topBar = (
    <>
{/* Tells the page whether the editor is stacked (the @4xl container query), to place the timeline. */}
      <span ref={probe} className="pointer-events-none absolute hidden size-px @4xl:block" aria-hidden="true" />
      <span ref={narrowProbe} className="pointer-events-none absolute hidden size-px @2xl:block" aria-hidden="true" />
      <EditorTopBar icon={MonitorPlay} title={route.title} subtitle={summary}
        start={(
          <>
            {/* On a phone, while editing, Recordings moves into the Project menu to leave room for undo and redo. */}
            {!(editing && narrow) && (
              <button type="button" className={barButton("ghost")} onClick={openLibrary} aria-label="Recordings" title="Recordings saved in this browser" aria-haspopup="dialog" data-testid="open-recordings">
                <Library className="size-3.5" aria-hidden="true" /><span className="hidden @6xl:inline" aria-hidden="true">Recordings</span>
              </button>
            )}
            {editing && (
              <span className="flex items-center gap-0.5" role="toolbar" aria-label="Editor tools">
                {!narrow && <BarDivider />}
                <AddMenu actions={addActions} disabled={Boolean(busy)} />
                <button type="button" className={toolButton} onClick={undo} disabled={!editor.canUndo} aria-label="Undo" title={`Undo (${formatBinding(shortcuts.undo)})`} aria-keyshortcuts={ariaShortcut(shortcuts.undo)}><Undo2 className="size-3.5" aria-hidden="true" /></button>
                <button type="button" className={toolButton} onClick={redo} disabled={!editor.canRedo} aria-label="Redo" title={`Redo (${formatBinding(shortcuts.redo)})`} aria-keyshortcuts={ariaShortcut(shortcuts.redo)}><Redo2 className="size-3.5" aria-hidden="true" /></button>
              </span>
            )}
          </>
        )}
        center={editing && (!stacked || narrow) && outputMenus}
        end={editing ? (
          <span className="flex items-center gap-0.5" role="toolbar" aria-label="Project">
            {stacked && !narrow && outputMenus}
            {/* The project's file actions in one menu: autosave keeps the work, so these are rarely needed. */}
            <MenuButton buttonClassName={toolButton} label="Project" menuLabel="Project" align="end" testId="project-menu" icon={<Ellipsis className="size-4" aria-hidden="true" />}>
              {(close) => (
                <>
                  {narrow && <MenuItem className={menuItemClass} icon={<Library />} label="Recordings" hint="saved here" onSelect={() => { close(); openLibrary() }} />}
                  <MenuItem className={menuItemClass} icon={<FilePlus2 />} label="New project" onSelect={() => { close(); newProject() }} />
                  <MenuItem className={menuItemClass} icon={<FolderOpen />} label="Open a project file" hint={PROJECT_EXTENSION} disabled={Boolean(busy)} onSelect={() => { close(); projectInput.current?.click() }} />
                  <MenuItem className={menuItemClass} icon={<Save />} label="Save as a project file" hint="with its recordings" disabled={Boolean(busy)} testId="save-project" onSelect={() => { close(); void saveProject() }} />
                  <MenuDivider />
                  <MenuItem className={menuItemClass} icon={<Keyboard />} label="Keyboard shortcuts" hint={formatBinding(shortcuts.openShortcuts)} testId="open-shortcuts" onSelect={() => { close(); openShortcuts() }} />
                </>
              )}
            </MenuButton>
            <button type="button" className={cn(barButton("primary"), "ml-1.5")} onClick={() => { player?.pause(); setExporting(true) }} aria-haspopup="dialog" data-testid="export"><Download className="size-3.5" aria-hidden="true" /> Export</button>
          </span>
        ) : (
          <span className="hidden items-center gap-1.5 rounded-full border border-border bg-card/60 px-2.5 py-1 text-[11px] text-muted-foreground @2xl:flex"><LockKeyhole className="size-3" aria-hidden="true" /> Stays on this device</span>
        )} />
      {notice && (
        <div className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[11px]", notice.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-foreground/[0.03] text-muted-foreground")} role={notice.error ? "alert" : "status"} data-testid="editor-notice">
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={() => setNotice(null)}><X className="size-3" aria-hidden="true" /></button>
        </div>
      )}
    </>
  )

  const timeline = editing && (
    <div className="min-w-0 shrink-0 @4xl:max-h-[44svh] @4xl:overflow-y-auto" data-testid="timeline-area">
      <Timeline editor={editor} doc={doc} player={player} actions={actions} />
    </div>
  )

  let frame: React.ReactNode
  if (busy) {
    frame = (
      <EditorFrame topBar={topBar} className={FRAME_CLASS} layoutId="screen-recorder" fullscreenKey={false} fullscreenShortcut={formatBinding(shortcuts.fullScreen)}>
        <CanvasArea label="Working" className="min-h-[420px]">
          <div className="flex flex-col items-center justify-center gap-3 p-6" role="status" aria-live="polite" data-testid="busy">
            <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
            <p className="text-[13px]">{busy.label}…</p>
            <div className="w-56"><ProgressBar value={busy.value} label={busy.label} /></div>
          </div>
        </CanvasArea>
      </EditorFrame>
    )
  } else if (showRecorder) {
    frame = (
      <EditorFrame topBar={topBar} className={FRAME_CLASS} layoutId="screen-recorder" fullscreenKey={false} fullscreenShortcut={formatBinding(shortcuts.fullScreen)}>
        <CanvasArea label="Record" className="min-h-[560px]">
          <RecordBackdrop doc={doc} />
          <RecordView editor={editor} onImport={(file) => void importRecording(file)} onOpenProject={(file) => void openProject(file)} onCancel={hasTake ? () => setRecording(false) : undefined}
            onNotice={onNotice} append={recording === "append" && hasTake} />
        </CanvasArea>
      </EditorFrame>
    )
  } else {
    frame = (
      <EditorFrame topBar={topBar} testId="workspace" className={FRAME_CLASS} layoutId="screen-recorder" fullscreenKey={false} fullscreenShortcut={formatBinding(shortcuts.fullScreen)} leftLabel="Look" rightLabel="Properties"
        left={<LookPanel editor={editor} doc={doc} onNotice={onNotice} />}
        right={<Inspector editor={editor} doc={doc} onNotice={onNotice} zoomActions={actions} />}
        below={stacked ? undefined : timeline}>
        {/* "Record another take" lives in the Add menu; the preview gets the room. No dot grid behind a video. */}
        <CanvasArea label="Preview" className="h-[min(64svh,calc((100cqw_-_26px)/var(--sr-ratio)_+_26px))] min-h-0 flex-none @4xl:h-auto @4xl:min-h-[260px] @4xl:flex-1" cardClassName="bg-none!">
          <div className="absolute inset-0"><Stage editor={editor} doc={doc} onPlayer={onPlayer} /></div>
        </CanvasArea>
        {stacked && timeline}
      </EditorFrame>
    )
  }

  return (
    <PlayerContext.Provider value={player}>
      <div className={cn(styles.root, "@container h-full min-h-0 overflow-y-auto @4xl:overflow-hidden")} data-testid="screen-recorder" style={{ "--sr-ratio": outputRatio(doc) } as React.CSSProperties}
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }} onDrop={onDrop}>
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" className="sr-only" tabIndex={-1} aria-label="Choose an image to add"
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void addImage(file) }} />
        <input ref={videoInput} type="file" accept="video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv" className="sr-only" tabIndex={-1} aria-label="Choose a video to add as a take"
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importRecording(file, true) }} />
        <input ref={musicInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac" className="sr-only" tabIndex={-1} aria-label="Choose background music"
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void addMusic(file) }} />
        <input ref={projectInput} type="file" accept={`${PROJECT_EXTENSION},application/zip`} className="sr-only" tabIndex={-1} aria-label="Choose a project file to open"
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openProject(file) }} />

        {frame}

        {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
        {exporting && <ExportDialog doc={doc} media={editor.media} onClose={() => setExporting(false)} />}
        {library && <RecordingsDialog editor={editor} doc={hasTake ? doc : null} player={player} onClose={() => setLibrary(false)} onOpened={(name) => { setLibrary(false); setRecording(false); setNotice({ text: `Opened “${name}”.` }) }} />}
      </div>
    </PlayerContext.Provider>
  )
}

"use client"

import * as React from "react"

import { MediaEngine } from "@/lib/media/engine"
import { isUserFacing, MediaCancelledError } from "@/lib/media/model/errors"
import { canRedo, canUndo, createHistory, push, redo, undo, type History } from "@/lib/projects/history"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { createDocument, newId, PROJECT_RATE, remapAssets, timelineEnd, usedAssets, type PodcastDocument } from "../model/document"
import { planMix } from "../model/mix"
import { heldBytes, loadRecording, PodcastWorker } from "../lib/client"
import { Player } from "../lib/player"
import { autosave, unpackProject } from "../lib/projects"
import type { AssetAnalysis } from "../lib/protocol"

export type MediaState = { status: "loading"; progress: number } | { status: "ready"; analysis: AssetAnalysis } | { status: "error"; message: string }

export type Task = { label: string; stage: string; progress: number; cancel: () => void }

export type Notice = { text: string; error?: boolean }

export type SaveState = "idle" | "saving" | "saved" | "failed" | "off"

const AUTOSAVE_DELAY = 500

const errorText = (error: unknown, fallback: string) => (isUserFacing(error) || (error instanceof Error && error.name === "ProjectError") ? (error as Error).message : fallback)

/**
 * The editor's state and everything that changes it: the document with its undo history (and a draft shown while
 * something is dragged), the recordings and their decoding, playback, one long job at a time, and autosave.
 */
export function usePodcastEditor() {
  const [history, setHistory] = React.useState<History<PodcastDocument> | null>(null)
  const [draft, setDraft] = React.useState<PodcastDocument | null>(null)
  const [media, setMedia] = React.useState<Record<string, MediaState>>({})
  const [selectedClip, setSelectedClip] = React.useState<string | null>(null)
  const [selectedTrack, setSelectedTrack] = React.useState<string | null>(null)
  const [playhead, setPlayheadState] = React.useState(0)
  const [playing, setPlaying] = React.useState(false)
  const [task, setTask] = React.useState<Task | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [lastSave, setLastSave] = React.useState<{ doc: PodcastDocument; ok: boolean } | null>(null)
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)

  const blobs = React.useRef(new Map<string, Blob>())
  /** Recordings being read that no clip plays yet: kept until the clip is added. */
  const pending = React.useRef(new Set<string>())
  const runtime = React.useRef<{ worker: PodcastWorker; engine: MediaEngine; player: Player } | null>(null)
  const loads = React.useRef<Promise<unknown>>(Promise.resolve())
  const mediaRef = React.useRef(media)
  React.useEffect(() => { mediaRef.current = media }, [media])

  const get = React.useCallback(() => {
    if (!runtime.current) {
      const worker = new PodcastWorker()
      runtime.current = { worker, engine: new MediaEngine(), player: new Player(worker) }
    }
    return runtime.current
  }, [])

  const present = history?.present ?? null
  const doc = draft ?? present

  /* -------------------------------------------------------- recordings */

  const setOne = React.useCallback((id: string, state: MediaState | null) => {
    setMedia((current) => {
      const next = { ...current }
      if (state) next[id] = state
      else delete next[id]
      return next
    })
  }, [])

  /** Reads recordings into the worker one after another. Resolves with the ones that failed. */
  const loadMedia = React.useCallback((entries: [string, Blob][]) => {
    const { worker, engine } = get()
    for (const [id, blob] of entries) {
      blobs.current.set(id, blob)
      setOne(id, { status: "loading", progress: 0 })
    }
    const run = loads.current.then(async () => {
      const failed: { id: string; message: string }[] = []
      for (const [id, blob] of entries) {
        const ready = Object.entries(mediaRef.current).flatMap(([other, state]) => (other !== id && state.status === "ready" ? [{ duration: state.analysis.frames / PROJECT_RATE, channels: state.analysis.channels }] : []))
        try {
          const analysis = await loadRecording(engine, worker, id, blob, heldBytes(ready), (progress) => setOne(id, { status: "loading", progress }))
          setOne(id, { status: "ready", analysis })
          mediaRef.current = { ...mediaRef.current, [id]: { status: "ready", analysis } }
        } catch (error) {
          const message = errorText(error, "This recording couldn’t be read. It may be damaged, or in a format this browser can’t decode.")
          setOne(id, { status: "error", message })
          failed.push({ id, message })
        }
      }
      return failed
    })
    loads.current = run.catch(() => undefined)
    return run
  }, [get, setOne])

  const forget = React.useCallback((ids: string[]) => {
    const { worker } = get()
    for (const id of ids) {
      blobs.current.delete(id)
      setOne(id, null)
      void worker.call({ type: "asset-drop", asset: id }).catch(() => undefined)
    }
  }, [get, setOne])

  // Recordings no longer in the document (after deleting the last clip that played one, or undoing an import) are
  // let go of; ones that come back with redo are read again.
  React.useEffect(() => {
    if (!present) return
    const used = new Set(usedAssets(present))
    const gone = Object.keys(mediaRef.current).filter((id) => !used.has(id) && !pending.current.has(id) && !(history?.past.some((step) => step.assets[id]) || history?.future.some((step) => step.assets[id])))
    if (gone.length) forget(gone)
    const missing = [...used].filter((id) => !mediaRef.current[id] && blobs.current.has(id))
    if (missing.length) void loadMedia(missing.map((id) => [id, blobs.current.get(id)!]))
  }, [present, history, forget, loadMedia])

  /* -------------------------------------------------------- start and restore */

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await autosave.load() : null
      if (cancelled) return
      const start = saved?.doc ?? createDocument()
      setHistory(createHistory(start))
      setSelectedTrack(start.tracks[0]?.id ?? null)
      if (saved) {
        setLastSave({ doc: saved.doc, ok: true })
        void loadMedia([...saved.blobs])
      }
    })()
    return () => { cancelled = true }
  }, [loadMedia])

  React.useEffect(() => () => {
    runtime.current?.player.dispose()
    runtime.current?.engine.dispose()
    runtime.current?.worker.dispose()
    runtime.current = null
  }, [])

  // Autosave shortly after each change, unless "Keep files after reload" is off (then what was kept is cleared).
  React.useEffect(() => {
    if (!present || !keepFiles) return
    const timer = window.setTimeout(() => {
      autosave.save(present, blobs.current).then(() => setLastSave({ doc: present, ok: true }), () => setLastSave({ doc: present, ok: false }))
    }, AUTOSAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [present, keepFiles])

  React.useEffect(() => {
    if (!keepFiles) void autosave.clear().catch(() => undefined)
  }, [keepFiles])

  /* -------------------------------------------------------- editing */

  const commit = React.useCallback((next: PodcastDocument | ((doc: PodcastDocument) => PodcastDocument), key?: string) => {
    setDraft(null)
    setHistory((current) => {
      if (!current) return current
      const value = typeof next === "function" ? next(current.present) : next
      return push(current, value, { key })
    })
  }, [])

  const preview = React.useCallback((next: PodcastDocument) => setDraft(next), [])
  const cancelPreview = React.useCallback(() => setDraft(null), [])

  /**
   * Reads a new recording; `place` then adds it to the document (as one undo step) once its length is known.
   * Resolves with an error message, or null when it was added.
   */
  const addRecording = React.useCallback(async (blob: Blob, place: (doc: PodcastDocument, id: string, analysis: AssetAnalysis) => PodcastDocument): Promise<string | null> => {
    const id = newId("asset")
    pending.current.add(id)
    try {
      const failed = await loadMedia([[id, blob]])
      if (failed.length) {
        forget([id])
        return failed[0].message
      }
      const state = mediaRef.current[id]
      if (state?.status !== "ready") return "This recording couldn’t be read."
      commit((current) => place(current, id, state.analysis))
      return null
    } finally {
      // After the commit has rendered, so the clean-up never sees it unused.
      window.setTimeout(() => pending.current.delete(id), 0)
    }
  }, [commit, forget, loadMedia])

  /* -------------------------------------------------------- the mix and playback */

  const envelopes = React.useCallback((id: string) => {
    const state = media[id]
    return state?.status === "ready" ? state.analysis.envelope : undefined
  }, [media])

  const plan = React.useMemo(() => (present ? planMix(present, envelopes) : null), [present, envelopes])
  const planKey = React.useMemo(() => (plan ? newId("mix") : ""), [plan])

  /** Makes sure the worker has the current mix; returns its key and length. */
  const mixReady = React.useCallback(async () => {
    if (!plan) throw new Error("No episode is open.")
    await get().worker.usePlan(planKey, plan)
    return { key: planKey, frames: plan.frames }
  }, [get, plan, planKey])

  const playheadRef = React.useRef(0)
  const setPlayhead = React.useCallback((seconds: number) => {
    playheadRef.current = Math.max(0, seconds)
    setPlayheadState(playheadRef.current)
  }, [])

  const stop = React.useCallback(() => {
    const player = runtime.current?.player
    if (player?.playing) setPlayhead(player.position)
    player?.stop()
    setPlaying(false)
  }, [setPlayhead])

  const playFrom = React.useCallback(async (seconds: number) => {
    const { player } = get()
    try {
      const { key, frames } = await mixReady()
      if (frames <= 0) return
      const from = seconds * PROJECT_RATE >= frames - PROJECT_RATE / 20 ? 0 : seconds
      player.onEnded = () => { setPlaying(false); setPlayhead(frames / PROJECT_RATE) }
      player.onError = (error) => { setPlaying(false); setNotice({ text: errorText(error, "Playback stopped."), error: true }) }
      await player.play(key, from, frames)
      setPlayhead(from)
      setPlaying(true)
    } catch (error) {
      setPlaying(false)
      setNotice({ text: errorText(error, "Playback couldn’t start in this browser."), error: true })
    }
  }, [get, mixReady, setPlayhead])

  const togglePlay = React.useCallback(() => {
    if (runtime.current?.player.playing) stop()
    else void playFrom(playheadRef.current)
  }, [playFrom, stop])

  const seek = React.useCallback((seconds: number) => {
    const target = Math.max(0, seconds)
    setPlayhead(target)
    if (runtime.current?.player.playing) void playFrom(target)
  }, [playFrom, setPlayhead])

  // The playhead follows the sound while playing.
  React.useEffect(() => {
    if (!playing) return
    let frame = 0
    const step = () => {
      const player = runtime.current?.player
      if (player?.playing) {
        playheadRef.current = player.position
        setPlayheadState(player.position)
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  // An edit while playing is heard at once: playback carries on from where it is with the new mix.
  React.useEffect(() => {
    if (runtime.current?.player.playing) void playFrom(runtime.current.player.position)
  }, [planKey, playFrom])

  /* -------------------------------------------------------- long jobs */

  const taskRef = React.useRef<Task | null>(null)

  /** Runs one long job with progress and Cancel. Resolves with its result, or null when cancelled or failed. */
  const runTask = React.useCallback(async <T,>(label: string, work: (signal: AbortSignal, progress: (value: number, stage: string) => void) => Promise<T>, failure: string): Promise<T | null> => {
    if (taskRef.current) return null
    const controller = new AbortController()
    const current: Task = { label, stage: label, progress: 0, cancel: () => controller.abort() }
    taskRef.current = current
    setTask(current)
    setNotice(null)
    try {
      return await work(controller.signal, (progress, stage) => setTask((value) => (value ? { ...value, progress, stage } : value)))
    } catch (error) {
      if (error instanceof MediaCancelledError || controller.signal.aborted) setNotice({ text: `${label}: cancelled.` })
      else setNotice({ text: errorText(error, failure), error: true })
      return null
    } finally {
      taskRef.current = null
      setTask(null)
    }
  }, [])

  /* -------------------------------------------------------- projects */

  /** Opens a project file. Nothing changes unless the whole file checks out and every recording decodes. */
  const openProject = React.useCallback(async (file: File) => {
    stop()
    return runTask("Opening the project", async (signal, progress) => {
      const opened = await unpackProject(file)
      // Fresh ids for the recordings, so they can't collide with what's open.
      const ids = new Map(Object.keys(opened.doc.assets).map((id) => [id, newId("asset")]))
      const doc = remapAssets(opened.doc, ids)
      const entries: [string, Blob][] = [...opened.blobs].map(([id, blob]) => [ids.get(id)!, blob])
      progress(0.2, "Reading the recordings")
      const failed = await loadMedia(entries)
      if (signal.aborted || failed.length) {
        forget(entries.map(([id]) => id))
        if (failed.length) {
          const name = doc.assets[failed[0].id]?.name ?? "a recording"
          throw Object.assign(new Error(`This project is damaged: “${name}” couldn’t be read. ${failed[0].message}`), { name: "ProjectError" })
        }
        throw new MediaCancelledError()
      }
      setHistory(createHistory(doc))
      setDraft(null)
      setSelectedClip(null)
      setSelectedTrack(doc.tracks[0]?.id ?? null)
      setPlayhead(0)
      setNotice({ text: `Opened “${file.name}”.` })
      return doc
    }, "That project couldn’t be opened.")
  }, [forget, loadMedia, runTask, setPlayhead, stop])

  const newEpisode = React.useCallback(() => {
    stop()
    const doc = createDocument()
    setHistory(createHistory(doc))
    setDraft(null)
    setSelectedClip(null)
    setSelectedTrack(doc.tracks[0].id)
    setPlayhead(0)
    setNotice(null)
  }, [setPlayhead, stop])

  const saveState: SaveState = !keepFiles ? "off" : !present || (!present.clips.length && !lastSave) ? "idle" : lastSave?.doc !== present ? "saving" : lastSave.ok ? "saved" : "failed"

  return {
    doc,
    present,
    phase: history ? ("editing" as const) : ("loading" as const),
    media,
    blobs: React.useCallback(() => blobs.current, []),
    commit,
    preview,
    cancelPreview,
    dragging: draft !== null,
    undo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? undo(current) : current)) }, []),
    redo: React.useCallback(() => { setDraft(null); setHistory((current) => (current ? redo(current) : current)) }, []),
    canUndo: history ? canUndo(history) : false,
    canRedo: history ? canRedo(history) : false,
    selectedClip: doc && selectedClip && doc.clips.some((clip) => clip.id === selectedClip) ? selectedClip : null,
    selectClip: setSelectedClip,
    selectedTrack: doc && selectedTrack && doc.tracks.some((track) => track.id === selectedTrack) ? selectedTrack : doc?.tracks[0]?.id ?? null,
    selectTrack: setSelectedTrack,
    addRecording,
    playhead,
    playing,
    togglePlay,
    seek,
    stop,
    duration: present ? timelineEnd(present) : 0,
    mixReady,
    worker: () => get().worker,
    task,
    runTask,
    notice,
    setNotice,
    openProject,
    newEpisode,
    saveState,
  }
}

export type PodcastEditor = ReturnType<typeof usePodcastEditor>

"use client"

import * as React from "react"
import { CircleAlert, Download, Eraser, ImageIcon, LoaderCircle, Redo2, RotateCcw, Square, Undo2, Upload, X } from "lucide-react"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { cn } from "@/lib/utils"

import { useAiModel } from "../hooks/use-ai-model"
import { CancelledError, detectEncoders } from "../lib/engine"
import { readImageInfo } from "../lib/image-info"
import { addStroke, EMPTY_HISTORY, redoStroke, undoStroke, type StrokeHistory } from "../model/ai-mask"
import { sizeLimit } from "../model/ai-tiling"
import { formatBytes, IMAGE_ACCEPT, keepFormat, outputName, type OutputFormat, type SniffedFormat } from "../model/formats"
import type { Size } from "../model/geometry"
import { AiModelCard } from "./ai-model-card"
import { Note, Slider } from "./controls"
import { ImageToolLayout, ProgressBar, SettingsPanel } from "./image-tool-ui"
import { MaskPainter } from "./mask-painter"

type Version = { file: File; size: Size; format: SniffedFormat }

/** The original and each result after it; `index` is the one shown. Painting always applies to that one. */
type EditState = { versions: Version[]; index: number; history: StrokeHistory }

const EMPTY: EditState = { versions: [], index: 0, history: EMPTY_HISTORY }

type Notice = { tone: "info" | "error"; text: string }

export function RemoveObjectPage({ route }: { route: WorkspaceRoute }) {
  const model = useAiModel("inpaint")
  const [edit, setEdit] = useToolMemory<EditState>("image-remove-object:edit", EMPTY, {
    persist: (value) => value.versions.length <= 12,
  })
  const [brush, setBrush] = useToolMemory("image-remove-object:brush", 40)
  const [running, setRunning] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [showOriginal, setShowOriginal] = React.useState(false)
  const [encodable, setEncodable] = React.useState<ReadonlySet<OutputFormat>>(() => new Set(["jpeg", "png"]))
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = React.useState(false)
  const hintId = React.useId()

  React.useEffect(() => {
    let live = true
    void detectEncoders().then((found) => { if (live) setEncodable(found) })
    return () => { live = false }
  }, [])

  const current = edit.versions[edit.index]
  const original = edit.versions[0]
  const { strokes, undone } = edit.history
  const ready = model.state.status === "ready"

  async function choose(list: FileList | File[]) {
    const file = Array.from(list).find((item) => item.size > 0)
    if (!file || running) return
    const info = await readImageInfo(file)
    if (!info.size) return setNotice({ tone: "error", text: "This doesn’t look like an image this browser can open." })
    const limit = sizeLimit(info.size)
    if (limit) return setNotice({ tone: "error", text: limit })
    setNotice(null)
    setShowOriginal(false)
    setEdit({ versions: [{ file, size: info.size, format: info.format }], index: 0, history: EMPTY_HISTORY })
  }

  const changeHistory = (change: (history: StrokeHistory) => StrokeHistory) => {
    if (running) return
    setEdit((state) => ({ ...state, history: change(state.history) }))
  }
  const undo = () => changeHistory(undoStroke)
  const redo = () => changeHistory(redoStroke)
  const clearMask = () => changeHistory(() => EMPTY_HISTORY)

  async function run() {
    if (!current || !strokes.length || running || !ready) return
    setRunning(true)
    setNotice(null)
    setProgress(0.01)
    setShowOriginal(false)
    const format = keepFormat(current.format, encodable)
    try {
      const engine = model.getEngine()
      const result = await engine.run(current.file, { kind: "inpaint", strokes, format, quality: 0.95 }, setProgress)
      const file = new File([result.blob], outputName(original.file.name, "edited", format), { type: result.blob.type })
      // The result becomes the image to keep painting on; later versions (after an undo) are dropped.
      setEdit((state) => ({
        versions: [...state.versions.slice(0, state.index + 1), { file, size: { width: result.width, height: result.height }, format }],
        index: state.index + 1,
        history: EMPTY_HISTORY,
      }))
    } catch (error) {
      if (error instanceof CancelledError) setNotice({ tone: "info", text: "Stopped. The image is unchanged." })
      else setNotice({ tone: "error", text: error instanceof Error ? error.message : String(error) })
    } finally {
      setRunning(false)
      setProgress(0)
    }
  }

  function cancel() {
    // Terminating the worker is the only way to stop the model mid-run; the next run loads it again.
    model.getEngine().dispose()
  }

  const step = (by: number) => {
    if (running) return
    setShowOriginal(false)
    setEdit((state) => ({ ...state, index: Math.min(state.versions.length - 1, Math.max(0, state.index + by)), history: EMPTY_HISTORY }))
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return
    const mod = event.ctrlKey || event.metaKey
    if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
    else if (mod && event.key.toLowerCase() === "y") { event.preventDefault(); redo() }
    else if (event.key === "[") setBrush((value) => Math.max(8, value - 8))
    else if (event.key === "]") setBrush((value) => Math.min(160, value + 8))
  }

  const shown = showOriginal ? original : current

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Eraser className="size-5" aria-hidden="true" />} title="Remove objects">
          <AiModelCard model={model} />
          <Slider label="Brush size" value={brush} min={8} max={160} step={4} suffix=" px" onChange={setBrush} hint="Cover the whole object, with a little margin. Keys: [ and ] change the size." />
          <Note>Paint over what should go, then remove it. Keep going on the result as many times as you like. Works best on small things against a simple background.</Note>
          <div className="space-y-3 border-t border-border pt-5">
            {running ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{progress < 0.05 ? "Loading the model…" : "Removing…"}</span><span className="tabular-nums">{Math.round(progress * 100)}%</span></p>
                  <ProgressBar value={progress} label="Removing the painted area" />
                </div>
                <ActionButton tone="secondary" onClick={cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : (
              <ActionButton tone={edit.index > 0 && !strokes.length ? "secondary" : "primary"} onClick={() => void run()} disabled={!current || !strokes.length || !ready} className="w-full">
                <Eraser className="size-4" aria-hidden="true" /> Remove painted area
              </ActionButton>
            )}
            {!running && edit.index > 0 && current && (
              <ActionButton tone={strokes.length ? "secondary" : "primary"} onClick={() => downloadPdfArtifact(current.file, current.file.name)} className="w-full">
                <Download className="size-4" aria-hidden="true" /> Download image
              </ActionButton>
            )}
            {!current && <p className="text-[11px] leading-5 text-muted-foreground">Add an image to start.</p>}
            {current && !strokes.length && !running && <p className="text-[11px] leading-5 text-muted-foreground">Paint over something on the image first.</p>}
            {notice && <p className={cn("flex items-start gap-1.5 rounded-xl border px-3 py-2.5 text-[11px] leading-4", notice.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={notice.tone === "error" ? "alert" : "status"}>{notice.tone === "error" && <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}{notice.text}</p>}
          </div>
        </SettingsPanel>
      }
    >
      <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="remove-object-heading" onKeyDown={onKeyDown}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id="remove-object-heading" className="text-[13px]/[18px] font-medium">{current ? "Paint over what to remove" : "Image"}</h2>
            <p className="mt-1 truncate text-[12px]/[16px] text-muted-foreground" data-testid="remove-object-status">
              {current ? `${original.file.name} · ${current.size.width} × ${current.size.height} · ${formatBytes(current.file.size)}${edit.index ? ` · ${edit.index} removal${edit.index === 1 ? "" : "s"}` : ""}` : "One JPG, PNG, WebP or AVIF photo at a time."}
            </p>
          </div>
          {current && (
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={() => { setEdit(EMPTY); setNotice(null) }} disabled={running} aria-label="Remove the image"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()} disabled={running}><Upload className="size-4" aria-hidden="true" /> Change image</ActionButton>
            </div>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" accept={IMAGE_ACCEPT} aria-label="Choose image" tabIndex={-1} onChange={(event) => { if (event.target.files) void choose(event.target.files); event.target.value = "" }} />

        {!current ? (
          <div className="p-4 sm:p-5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); void choose(event.dataTransfer.files) }}
              className={cn("group flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[360px]", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]")}
            >
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><ImageIcon className="size-6" aria-hidden="true" /></span>
              <span className="mt-5 text-base font-medium text-foreground">Drop an image here</span>
              <span className="mt-2 max-w-sm text-[13px] leading-6 text-muted-foreground">or choose one from this device. It’s edited in this tab.</span>
              <ActionLabel className="mt-5">Choose image</ActionLabel>
            </button>
          </div>
        ) : (
          <div className="space-y-4 p-3 sm:p-5">
            <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Mask">
              <ActionButton tone="secondary" size="sm" onClick={undo} disabled={running || !strokes.length} title="Undo stroke (Ctrl+Z)"><Undo2 className="size-3.5" aria-hidden="true" /> Undo</ActionButton>
              <ActionButton tone="secondary" size="sm" onClick={redo} disabled={running || !undone.length} title="Redo stroke (Ctrl+Shift+Z)"><Redo2 className="size-3.5" aria-hidden="true" /> Redo</ActionButton>
              <ActionButton tone="secondary" size="sm" onClick={clearMask} disabled={running || !strokes.length}>Clear mask</ActionButton>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
              <ActionButton tone="secondary" size="sm" onClick={() => step(-1)} disabled={running || edit.index === 0} title="Go back to before the last removal"><RotateCcw className="size-3.5" aria-hidden="true" /> Undo removal</ActionButton>
              {edit.index < edit.versions.length - 1 && <ActionButton tone="secondary" size="sm" onClick={() => step(1)} disabled={running}>Redo removal</ActionButton>}
              {edit.index > 0 && (
                <ActionButton tone="secondary" size="sm" aria-pressed={showOriginal} onClick={() => setShowOriginal((value) => !value)} disabled={running}>{showOriginal ? "Show result" : "Show original"}</ActionButton>
              )}
            </div>
            <div className="relative">
              <MaskPainter image={shown.file} size={shown.size} strokes={showOriginal ? [] : strokes} brush={brush} disabled={running || showOriginal} describedBy={hintId} onStroke={(stroke) => changeHistory((history) => addStroke(history, stroke))} />
              {running && <span className="absolute inset-0 flex items-center justify-center"><LoaderCircle className="size-6 animate-spin text-white drop-shadow" aria-hidden="true" /></span>}
            </div>
            <p id={hintId} className="text-center text-[11px] leading-5 text-muted-foreground">
              {showOriginal ? "Showing the original. Switch back to keep editing." : "Drag over the object to paint it. Ctrl+Z undoes a stroke."}
            </p>
          </div>
        )}
      </section>
    </ImageToolLayout>
  )
}

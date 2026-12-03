"use client"

import * as React from "react"
import { Download, ImagePlus, Video, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { labelClass, Segmented, Toggle } from "@/components/media-tools/controls"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { formatBytes, formatTime } from "@/lib/media/model/formats"

import {
  AUDIOGRAM_DEFAULTS, AUDIOGRAM_SIZES, clampAudiogramRange, MAX_AUDIOGRAM_SECONDS,
  type AudiogramSettings, type AudiogramSize, type AudiogramStyle,
} from "../model/audiogram"
import { fileStem, mixKey, PROJECT_RATE, type PodcastDocument } from "../model/document"
import { BITRATES, EPISODE_FORMATS, episodeName, estimateBytes, EXPORT_DEFAULTS, isLossless, type EpisodeFormat, type ExportSettings } from "../model/export"
import { exportEpisode, renderAudiogram } from "../lib/jobs"
import type { PodcastEditor } from "../hooks/use-podcast-editor"
import { Hint, NumberBox, Panel, smallButton, TextBox } from "./ui"

/* ------------------------------------------------------------------ export */

export function ExportPanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const [settings, setSettings] = React.useState<ExportSettings>({ ...EXPORT_DEFAULTS, channels: doc.master.channels })
  const format = EPISODE_FORMATS.find((item) => item.value === settings.format)!
  const estimate = estimateBytes(settings, editor.duration)
  const normalised = doc.master.target !== null
  const stale = normalised && doc.master.mixKey !== mixKey(doc)
  const channelsDiffer = normalised && doc.master.channels !== settings.channels

  async function run() {
    const result = await editor.runTask("Exporting", async (signal, progress) => {
      const { key, frames } = await editor.mixReady()
      if (!frames) throw Object.assign(new Error("Add some audio first."), { name: "ProjectError" })
      return exportEpisode({ worker: editor.worker(), key, frames, settings, title: doc.name, chapters: doc.chapters, onProgress: progress, signal })
    }, "The episode couldn’t be exported.")
    if (!result) return
    const name = episodeName(doc.name, settings.format)
    downloadPdfArtifact(result.blob, name)
    editor.setNotice({ text: `Exported “${name}” (${formatBytes(result.blob.size)}).` })
  }

  return (
    <Panel title="Export episode">
      <Segmented<EpisodeFormat> label="Format" value={settings.format} columns={5} onChange={(value) => setSettings((current) => ({ ...current, format: value }))}
        options={EPISODE_FORMATS.map((item) => ({ value: item.value, label: item.label, title: item.detail }))} />
      <Hint>{format.detail}</Hint>
      {!isLossless(settings.format) && (
        <Segmented label="Bitrate" value={String(settings.bitrate)} columns={5} onChange={(value) => setSettings((current) => ({ ...current, bitrate: Number(value) }))}
          options={BITRATES.map((rate) => ({ value: String(rate), label: `${rate / 1000}k` }))} />
      )}
      <Segmented label="Channels" value={String(settings.channels)} onChange={(value) => setSettings((current) => ({ ...current, channels: value === "1" ? 1 : 2 }))}
        options={[{ value: "2", label: "Stereo" }, { value: "1", label: "Mono" }]} />
      <div className="space-y-1 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] text-muted-foreground">
        <p>{formatTime(editor.duration)} · 48 kHz {settings.channels === 1 ? "mono" : "stereo"}{estimate !== null && <> · about {formatBytes(estimate)}</>}</p>
        <p className={cn2(stale || channelsDiffer || !normalised)}>
          {!normalised ? "Loudness not normalised (Episode tab)." : stale ? "The mix changed since it was normalised." : channelsDiffer ? `Normalised as ${doc.master.channels === 1 ? "mono" : "stereo"}; you’re exporting ${settings.channels === 1 ? "mono" : "stereo"}.` : `Normalised to ${doc.master.target} LUFS.`}
        </p>
        {doc.chapters.length > 0 && <p>{settings.format === "mp3" ? `${doc.chapters.length} chapter${doc.chapters.length === 1 ? "" : "s"} written into the file.` : "Chapters are written only into MP3s; export them as TXT or JSON from the Chapters tab."}</p>}
      </div>
      <ActionButton onClick={() => void run()} disabled={editor.task !== null || !doc.clips.length} className="w-full"><Download className="size-4" aria-hidden="true" /> Export {format.label}</ActionButton>
    </Panel>
  )
}

const cn2 = (warn: boolean) => (warn ? "text-amber-700 dark:text-amber-400" : "")

/* ------------------------------------------------------------------ audiogram */

type Made = { url: string; blob: Blob; name: string; width: number; height: number; duration: number }

export function AudiogramPanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const [settings, setSettings] = React.useState<AudiogramSettings>(() => ({ ...AUDIOGRAM_DEFAULTS, ...clampAudiogramRange(editor.playhead, editor.playhead + 30, editor.duration), title: doc.name }))
  const [image, setImage] = React.useState<{ blob: Blob; name: string } | null>(null)
  const [made, setMade] = React.useState<Made | null>(null)
  const imageInput = React.useRef<HTMLInputElement>(null)
  const range = clampAudiogramRange(settings.start, settings.end, editor.duration)
  const length = range.end - range.start
  const set = (change: Partial<AudiogramSettings>) => setSettings((current) => ({ ...current, ...change }))
  const transcriptUsable = doc.transcript !== null && doc.transcript.mixKey === mixKey(doc)

  React.useEffect(() => () => { if (made) URL.revokeObjectURL(made.url) }, [made])

  async function render() {
    const chosen = { ...settings, ...range, captions: settings.captions && doc.transcript !== null }
    const result = await editor.runTask("Making the audiogram", async (signal, progress) => {
      const { key } = await editor.mixReady()
      return renderAudiogram({ worker: editor.worker(), key, settings: chosen, image: image?.blob ?? null, transcript: doc.transcript, onProgress: progress, signal })
    }, "The audiogram couldn’t be made in this browser.")
    if (!result || result.kind !== "audiogram") return
    const name = `${fileStem(doc.name)}-audiogram.${result.container}`
    setMade({ url: URL.createObjectURL(result.blob), blob: result.blob, name, width: result.width, height: result.height, duration: result.duration })
  }

  return (
    <Panel title="Audiogram">
      <Hint>A short video for social posts: bars that move with the episode’s sound, the title and, optionally, captions. Up to {MAX_AUDIOGRAM_SECONDS / 60} minutes.</Hint>
      <div className="grid grid-cols-2 gap-2">
        <NumberBox label="From" value={range.start} min={0} max={Math.max(0, editor.duration - 1)} suffix="s" onCommit={(start) => set({ start, end: start + Math.max(1, length) })} />
        <NumberBox label="To" value={range.end} min={0} max={editor.duration} suffix="s" onCommit={(end) => set({ end })} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={smallButton} onClick={() => set({ start: editor.playhead, end: editor.playhead + Math.max(1, length) })}>Start at playhead</button>
        <span className="text-[10px] text-muted-foreground" data-testid="audiogram-length">{length.toFixed(1)} s</span>
      </div>
      <Segmented<AudiogramSize> label="Size" value={settings.size} columns={3} onChange={(size) => set({ size })}
        options={(Object.keys(AUDIOGRAM_SIZES) as AudiogramSize[]).map((value) => ({ value, label: { square: "Square", portrait: "9:16", landscape: "16:9" }[value], title: AUDIOGRAM_SIZES[value].label }))} />
      <Segmented<AudiogramStyle> label="Bars" value={settings.style} onChange={(style) => set({ style })}
        options={[{ value: "spectrum", label: "Spectrum", title: "Bars by pitch, low to high" }, { value: "wave", label: "Waveform", title: "The level over the last moment, like a scrolling wave" }]} />
      <div className="grid grid-cols-2 gap-2">
        <ColourField label="Background" value={settings.background} onChange={(background) => set({ background })} />
        <ColourField label="Bars and text" value={settings.foreground} onChange={(foreground) => set({ foreground })} />
      </div>
      <div>
        <span className={labelClass}>Background image</span>
        <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose a background image"
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) setImage({ blob: file, name: file.name }) }} />
        <div className="mt-1.5 flex items-center gap-1.5">
          <button type="button" className={smallButton} onClick={() => imageInput.current?.click()}><ImagePlus className="size-3.5" aria-hidden="true" /> {image ? "Change" : "Choose image"}</button>
          {image && <><span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground">{image.name}</span><button type="button" className={smallButton} aria-label="Remove background image" onClick={() => setImage(null)}><X className="size-3.5" aria-hidden="true" /></button></>}
        </div>
      </div>
      <TextBox label="Title" value={settings.title} maxLength={120} onCommit={(title) => set({ title })} />
      <Toggle label="Captions" description={doc.transcript ? (transcriptUsable ? "Burns the transcript’s phrases into the video." : "From the transcript, which is older than the latest edits.") : "Transcribe the episode first (Transcript tab)."} checked={settings.captions && doc.transcript !== null} onChange={(captions) => set({ captions })} />
      <Segmented<"mp4" | "webm"> label="Video" value={settings.container} onChange={(container) => set({ container })}
        options={[{ value: "mp4", label: "MP4 (H.264, AAC)" }, { value: "webm", label: "WebM (VP9, Opus)" }]} />
      <ActionButton onClick={() => void render()} disabled={editor.task !== null || length < 1 || !doc.clips.length} className="w-full"><Video className="size-4" aria-hidden="true" /> Make video</ActionButton>
      {made && (
        <div className="space-y-2" data-testid="audiogram-result">
          <video src={made.url} controls playsInline className="max-h-64 w-full rounded-xl border border-border bg-black object-contain" aria-label="Audiogram preview" />
          <p className="text-[10px] text-muted-foreground">{made.width} × {made.height} · {made.duration.toFixed(1)} s · {formatBytes(made.blob.size)}</p>
          <ActionButton tone="secondary" onClick={() => downloadPdfArtifact(made.blob, made.name)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download {made.name.split(".").pop()?.toUpperCase()}</ActionButton>
        </div>
      )}
      <Hint>{`Made at ${AUDIOGRAM_SIZES[settings.size].width} × ${AUDIOGRAM_SIZES[settings.size].height}, 30 frames a second, with this browser’s video encoder. The sound is the mix at ${PROJECT_RATE / 1000} kHz.`}</Hint>
    </Panel>
  )
}

function ColourField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <span className="mt-1.5 flex h-10 items-center gap-2 rounded-lg border border-border bg-background/40 px-1.5 focus-within:ring-1 focus-within:ring-ring @4xl:h-8">
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="size-8 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 outline-none @4xl:size-6" aria-label={label} />
        <span className="font-mono text-[10px] text-muted-foreground uppercase">{value}</span>
      </span>
    </label>
  )
}

"use client"

import * as React from "react"
import { AudioLines, Download, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaEngine } from "@/lib/media/engine"
import { CONTAINER } from "@/lib/media/model/formats"
import { MediaCancelledError } from "@/lib/media/model/errors"
import { canEncodeAudio } from "@/lib/media/model/paths"
import type { MediaCapabilities } from "@/lib/media/model/types"

import { downmix, mixDryWet, noiseFloor, RNNOISE_RATE, toDb } from "@/lib/speech/model/audio"
import { formatClock } from "@/lib/speech/model/cues"
import {
  DENOISE_FORMAT_LABEL, DENOISE_FORMATS, DENOISE_MAX_SECONDS, denoiseBitrate, denoisedName, denoiseMaxSeconds, keptChannels, resolveFormat, sourceFormat, type DenoiseFormat, type DenoiseFormatChoice,
} from "@/lib/speech/model/denoise-output"
import { encodeWav } from "@/lib/speech/model/wav"
import { decodeChannels } from "@/lib/speech/runtime/decode"
import { Denoiser } from "@/lib/speech/runtime/denoiser"
import { CancelledError } from "@/lib/speech/runtime/transcriber"
import { AUDIO_ACCEPT, DropZone, FileActions, formatBytes, Note, Panel, PrivacyNote, ProgressBar, SelectField, SettingsPanel, Slider, SpeechToolLayout, useBlobSource, useFilePicker } from "./speech-ui"

/** The original and the cleaned audio, one 48 kHz array per kept channel; `channels` is how many the file had. */
type Result = { source: string; dry: Float32Array[]; wet: Float32Array[]; channels: number }

/** Whether this browser can write a format: WAV always; the rest with its own encoder or the WebAssembly fallback. */
const canWrite = (format: DenoiseFormat, caps: MediaCapabilities | null) => !caps || format === "wav" || caps.webassembly || canEncodeAudio(CONTAINER[format].audio[0], caps)

export function NoiseReductionPage({ route }: { route: WorkspaceRoute }) {
  const [file, setFile] = useToolMemory<File | null>("noise-reduction:file", null)
  const [strength, setStrength] = useToolMemory<number>("noise-reduction:strength", 100)
  const [choice, setChoice] = useToolMemory<DenoiseFormatChoice>("noise-reduction:format", "source")
  // The samples are large: kept while moving between tools, never written to this browser's storage.
  const [result, setResult] = useToolMemory<Result | null>("noise-reduction:result", null, { persist: () => false })
  const [run, setRun] = React.useState<{ label: string; value: number } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState<{ label: string; value: number } | null>(null)
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const denoiser = React.useRef<Denoiser | null>(null)
  const engine = React.useRef<MediaEngine | null>(null)
  React.useEffect(() => () => {
    denoiser.current?.cancel()
    engine.current?.dispose()
  }, [])
  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => live && setCaps(found))
    return () => { live = false }
  }, [])
  const running = run !== null || saving !== null

  const picker = useFilePicker(AUDIO_ACCEPT, "Choose a recording", (next) => {
    if (running) return
    setFile(next)
    setResult(null)
    setError(null)
    setNotice(null)
  })

  async function reduce() {
    if (!file || running) return
    setError(null)
    setNotice(null)
    setResult(null)
    setRun({ label: "Reading the audio", value: 0.01 })
    const worker = (denoiser.current ??= new Denoiser())
    try {
      const audio = await decodeChannels(file, RNNOISE_RATE, { maxSeconds: denoiseMaxSeconds, keep: keptChannels })
      setRun({ label: "Removing noise", value: 0.05 })
      const wet = await worker.run(audio.planes, (value) => setRun({ label: "Removing noise", value: 0.05 + value * 0.95 }))
      setResult({ source: file.name, dry: audio.planes, wet, channels: audio.channels })
    } catch (failure) {
      if (failure instanceof CancelledError) setNotice("Stopped. Nothing was changed.")
      else setError(failure instanceof Error && failure.name === "SpeechError" ? failure.message : "Noise reduction failed. Try again, or try a shorter recording.")
    } finally {
      setRun(null)
    }
  }

  // The mix is redone (cheaply) when the strength changes; the cleaned audio itself is reused.
  const mixed = useDeferredMix(result, strength)

  const dryFloor = React.useMemo(() => (result ? toDb(noiseFloor(downmix(result.dry), RNNOISE_RATE)) : null), [result])
  const stats = React.useMemo(() => {
    if (dryFloor === null || !mixed) return null
    return { before: dryFloor, after: toDb(noiseFloor(downmix(mixed.planes), RNNOISE_RATE)) }
  }, [dryFloor, mixed])

  const original = file ? sourceFormat(file.name, file.type) : null
  const format = file ? resolveFormat(choice, file.name, file.type) : "wav"
  const writable = canWrite(format, caps)

  /** Encodes the cleaned audio at the chosen strength in the chosen format, through the media engine. */
  async function save() {
    if (!result || !mixed || saving) return
    setError(null)
    setNotice(null)
    setSaving({ label: "Encoding", value: 0 })
    const media = (engine.current ??= new MediaEngine())
    try {
      const { blob } = await media.run(null, { kind: "encode-audio", pcm: { sampleRate: RNNOISE_RATE, channels: mixed.planes }, container: format, bitrate: denoiseBitrate(format, mixed.planes.length) }, {
        onProgress: ({ stage, value }) => setSaving(stage === "loading-engine" ? { label: "Loading the encoder", value: 0 } : { label: "Encoding", value: stage === "processing" ? value : 0 }),
      })
      downloadPdfArtifact(blob, denoisedName(result.source, format))
    } catch (failure) {
      if (failure instanceof MediaCancelledError) setNotice("Stopped. Nothing was saved.")
      else setError(failure instanceof Error && failure.message ? failure.message : "The cleaned audio couldn’t be saved in this format. Try WAV.")
    } finally {
      setSaving(null)
    }
  }

  function cancel() {
    denoiser.current?.cancel()
    engine.current?.dispose()
    engine.current = null
  }

  const progress = run ?? saving
  const formatOptions = [
    { value: "source", label: original ? `Same as the original (${CONTAINER[original].label})` : "Same as the original (WAV)" },
    ...DENOISE_FORMATS.map((value) => ({ value, label: canWrite(value, caps) ? DENOISE_FORMAT_LABEL[value] : `${DENOISE_FORMAT_LABEL[value]} (not in this browser)` })),
  ]

  return (
    <SpeechToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<AudioLines className="size-5" aria-hidden="true" />} title="Noise reduction">
          <Slider label="Strength" value={strength} min={0} max={100} step={5} suffix="%" onChange={setStrength}
            hint="100% is fully cleaned. Lower blends some of the original back in, which can sound more natural on music or soft voices." />
          <SelectField label="Save as" value={choice} options={formatOptions} disabled={running} onChange={(value) => setChoice(value as DenoiseFormatChoice)} />
          <Note>
            Made for speech: RNNoise removes steady background sounds such as fans, hum, traffic and keyboard noise. Each channel is cleaned on its own, so stereo stays stereo; the result is 48 kHz.
            {(format === "mp3" || format === "flac") && " MP3 and FLAC are made with ffmpeg, loaded from this site the first time (about 10 MB)."}
            {" "}Up to {DENOISE_MAX_SECONDS / 60} minutes of mono or {DENOISE_MAX_SECONDS / 120} of stereo per file.
          </Note>
          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {progress ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{progress.label}</span><span className="tabular-nums">{Math.round(progress.value * 100)}%</span></p>
                  <ProgressBar value={progress.value} label={progress.label} />
                </div>
                <ActionButton tone="secondary" onClick={cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : result && mixed ? (
              <ActionButton onClick={() => void save()} disabled={!writable} className="w-full"><Download className="size-4" aria-hidden="true" /> Download {CONTAINER[format].label}</ActionButton>
            ) : (
              <ActionButton onClick={() => void reduce()} disabled={!file} className="w-full">Reduce noise</ActionButton>
            )}
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add a recording to start.</p>}
            {error && <Note tone="error">{error}</Note>}
            {notice && <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" role="status">{notice}</p>}
            <PrivacyNote>Everything happens in this browser tab, with nothing to download. Your recording is never uploaded.</PrivacyNote>
          </div>
        </SettingsPanel>
      }
    >
      <Panel id="noise-heading" title="Recording"
        detail={file ? `${file.name} · ${formatBytes(file.size)}` : "MP3, WAV, M4A, OGG, Opus or FLAC: a voice recording works best."}
        actions={file ? <FileActions noun="recording" disabled={running} onRemove={() => { setFile(null); setResult(null) }} onReplace={picker.choose} /> : undefined}>
        {picker.input}
        {!file ? (
          <DropZone title="Drop a recording here" hint="or choose one from this device. Noise is removed in this tab, and you can compare before and after." action="Choose a recording" onChoose={picker.choose} onFiles={picker.take} />
        ) : result && mixed ? (
          <div className="space-y-4">
            <Compare original={file} cleaned={mixed.blob} />
            {stats && (
              <p className="text-[11px] leading-5 text-muted-foreground" data-testid="noise-stats">
                Background level {formatDb(stats.before)} → {formatDb(stats.after)} ({formatDb(stats.after - stats.before, true)}) · {formatClock(result.dry[0].length / RNNOISE_RATE)} · {layoutLabel(result)} · saves as {DENOISE_FORMAT_LABEL[format]}
              </p>
            )}
          </div>
        ) : (
          <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-6 text-center">
            <AudioLines className="size-5 text-muted-foreground" aria-hidden="true" />
            <p className="max-w-xs text-[11px] leading-5 text-muted-foreground">{running ? "Working…" : "Press Reduce noise. Then listen to the original and the cleaned version side by side."}</p>
          </div>
        )}
      </Panel>
    </SpeechToolLayout>
  )
}

function layoutLabel(result: Result) {
  const kept = result.wet.length
  if (kept === result.channels) return kept === 1 ? "mono" : "stereo"
  return `${result.channels} channels mixed to ${kept === 1 ? "mono" : "stereo"}`
}

const formatDb = (value: number, signed = false) => (Number.isFinite(value) ? `${signed && value > 0 ? "+" : ""}${value.toFixed(0)} dB` : "silent")

/** The cleaned audio at the chosen strength, re-mixed a moment after the slider stops moving. */
function useDeferredMix(result: Result | null, strength: number) {
  const [mixed, setMixed] = React.useState<{ planes: Float32Array[]; blob: Blob; of: Result } | null>(null)
  React.useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => {
      const planes = strength >= 100 ? result.wet : result.wet.map((wet, channel) => mixDryWet(result.dry[channel], wet, strength / 100))
      // A WAV for the "After" player; the download is encoded in the chosen format when it's asked for.
      setMixed({ planes, blob: new Blob([encodeWav(planes, RNNOISE_RATE)], { type: "audio/wav" }), of: result })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [result, strength])
  return result && mixed?.of === result ? mixed : null
}

/** Two players and an A/B switch that jumps between them at the same moment. */
function Compare({ original, cleaned }: { original: Blob; cleaned: Blob }) {
  const before = React.useRef<HTMLAudioElement>(null)
  const after = React.useRef<HTMLAudioElement>(null)
  const [listening, setListening] = React.useState<"before" | "after">("after")
  useBlobSource(before, original)
  useBlobSource(after, cleaned)

  function switchTo(side: "before" | "after") {
    const from = side === "before" ? after.current : before.current
    const to = side === "before" ? before.current : after.current
    setListening(side)
    if (!from || !to) return
    const playing = !from.paused
    to.currentTime = Math.min(from.currentTime, Number.isFinite(to.duration) ? to.duration : from.currentTime)
    from.pause()
    if (playing) void to.play().catch(() => undefined)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Compare">
        <span className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">A/B</span>
        {(["before", "after"] as const).map((side) => (
          <button key={side} type="button" aria-pressed={listening === side} onClick={() => switchTo(side)}
            className={cn("min-h-9 rounded-xl border px-3 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", listening === side ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground")}>
            {side === "before" ? "Before (original)" : "After (cleaned)"}
          </button>
        ))}
      </div>
      <Player label="Before" audioRef={before} active={listening === "before"} onPlay={() => { setListening("before"); after.current?.pause() }} />
      <Player label="After" audioRef={after} active={listening === "after"} onPlay={() => { setListening("after"); before.current?.pause() }} />
    </div>
  )
}

function Player({ label, audioRef, active, onPlay }: { label: string; audioRef: React.RefObject<HTMLAudioElement | null>; active: boolean; onPlay: () => void }) {
  return (
    <figure className={cn("rounded-2xl border bg-card p-3 shadow-sm", active ? "border-primary/50 ring-1 ring-primary/30" : "border-border")}>
      <figcaption className="mb-2 text-[12px]/[16px] font-medium">{label}</figcaption>
      <audio ref={audioRef} controls preload="metadata" onPlay={onPlay} className="w-full" aria-label={`${label} noise reduction`} data-testid={`audio-${label.toLowerCase()}`} />
    </figure>
  )
}

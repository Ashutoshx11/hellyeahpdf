"use client"

import * as React from "react"
import { AudioLines, Download, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { mixDryWet, noiseFloor, RNNOISE_RATE, toDb } from "@/lib/speech/model/audio"
import { formatClock } from "@/lib/speech/model/cues"
import { encodeWav } from "@/lib/speech/model/wav"
import { decodeAudio } from "@/lib/speech/runtime/decode"
import { Denoiser } from "@/lib/speech/runtime/denoiser"
import { CancelledError } from "@/lib/speech/runtime/transcriber"
import { AUDIO_ACCEPT, DropZone, FileActions, formatBytes, Note, Panel, PrivacyNote, ProgressBar, SettingsPanel, Slider, SpeechToolLayout, stemOf, useBlobSource, useFilePicker } from "./speech-ui"

/** 48 kHz mono floats: two copies (original and cleaned) of 20 minutes are about 460 MB. */
const MAX_SECONDS = 20 * 60

type Result = { source: string; dry: Float32Array; wet: Float32Array; channels: number }

export function NoiseReductionPage({ route }: { route: WorkspaceRoute }) {
  const [file, setFile] = useToolMemory<File | null>("noise-reduction:file", null)
  const [strength, setStrength] = useToolMemory<number>("noise-reduction:strength", 100)
  // The samples are large: kept while moving between tools, never written to this browser's storage.
  const [result, setResult] = useToolMemory<Result | null>("noise-reduction:result", null, { persist: () => false })
  const [run, setRun] = React.useState<{ label: string; value: number } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const denoiser = React.useRef<Denoiser | null>(null)
  React.useEffect(() => () => denoiser.current?.cancel(), [])
  const running = run !== null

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
      const audio = await decodeAudio(file, RNNOISE_RATE, { maxSeconds: MAX_SECONDS })
      setRun({ label: "Removing noise", value: 0.05 })
      const wet = await worker.run(audio.samples, (value) => setRun({ label: "Removing noise", value: 0.05 + value * 0.95 }))
      setResult({ source: file.name, dry: audio.samples, wet, channels: audio.channels })
    } catch (failure) {
      if (failure instanceof CancelledError) setNotice("Stopped. Nothing was changed.")
      else setError(failure instanceof Error && failure.name === "SpeechError" ? failure.message : "Noise reduction failed. Try again, or try a shorter recording.")
    } finally {
      setRun(null)
    }
  }

  // The mix is redone (cheaply) when the strength changes; the cleaned audio itself is reused.
  const mixed = useDeferredMix(result, strength)

  const stats = React.useMemo(() => {
    if (!result || !mixed) return null
    return { before: toDb(noiseFloor(result.dry, RNNOISE_RATE)), after: toDb(noiseFloor(mixed.samples, RNNOISE_RATE)) }
  }, [result, mixed])

  return (
    <SpeechToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<AudioLines className="size-5" aria-hidden="true" />} title="Noise reduction">
          <Slider label="Strength" value={strength} min={0} max={100} step={5} suffix="%" onChange={setStrength}
            hint="100% is fully cleaned. Lower blends some of the original back in, which can sound more natural on music or soft voices." />
          <Note>Made for speech: RNNoise removes steady background sounds such as fans, hum, traffic and keyboard noise. The result is a mono 48 kHz WAV; saving in the original format is planned. Up to {MAX_SECONDS / 60} minutes per file.</Note>
          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {running ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{run.label}</span><span className="tabular-nums">{Math.round(run.value * 100)}%</span></p>
                  <ProgressBar value={run.value} label={run.label} />
                </div>
                <ActionButton tone="secondary" onClick={() => denoiser.current?.cancel()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : result && mixed ? (
              <ActionButton onClick={() => downloadPdfArtifact(mixed.blob, `${stemOf(result.source)}-clean.wav`)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download WAV</ActionButton>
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
                Background level {formatDb(stats.before)} → {formatDb(stats.after)} ({formatDb(stats.after - stats.before, true)}) · {formatClock(result.dry.length / RNNOISE_RATE)} · {result.channels > 1 ? `${result.channels} channels mixed to mono` : "mono"} · {formatBytes(mixed.blob.size)} WAV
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

const formatDb = (value: number, signed = false) => (Number.isFinite(value) ? `${signed && value > 0 ? "+" : ""}${value.toFixed(0)} dB` : "silent")

/** The cleaned audio at the chosen strength, re-mixed a moment after the slider stops moving. */
function useDeferredMix(result: Result | null, strength: number) {
  const [mixed, setMixed] = React.useState<{ samples: Float32Array; blob: Blob; of: Result } | null>(null)
  React.useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => {
      const samples = strength >= 100 ? result.wet : mixDryWet(result.dry, result.wet, strength / 100)
      setMixed({ samples, blob: new Blob([encodeWav([samples], RNNOISE_RATE)], { type: "audio/wav" }), of: result })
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
        <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">A/B</span>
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
      <figcaption className="mb-2 text-xs font-medium">{label}</figcaption>
      <audio ref={audioRef} controls preload="metadata" onPlay={onPlay} className="w-full" aria-label={`${label} noise reduction`} data-testid={`audio-${label.toLowerCase()}`} />
    </figure>
  )
}

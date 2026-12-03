"use client"

import * as React from "react"
import { AudioWaveform, CircleAlert, LoaderCircle, Pause, Play, Trash2, Upload } from "lucide-react"

import { Note, Segmented, Slider } from "@/components/media-tools/controls"
import { Waveform, type WaveformRegion } from "@/components/media-tools/waveform"
import { ActionButton } from "@/components/ui/action-button"
import { MediaJobError } from "@/lib/media/model/errors"
import { AUDIO_ACCEPT, formatTime } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useAudioClips, type Clip } from "../hooks/use-audio-clips"
import { useSelectionPlayer } from "../hooks/use-selection-player"
import { renderToBlob } from "../lib/pipeline"
import type { Analysis } from "@/lib/audio/analysis"
import { AUDIO_FORMAT_LABEL, AUDIO_FORMATS, audioFormatPath, audioOutputName, BITRATE_PRESETS, isLossless, pcmLimitError, type AudioFormat } from "../model/jobs"
import { sequence, spansToParts, toFrames } from "@/lib/audio/render"
import { detectSilence, keptSpans, SILENCE_DEFAULTS, spanKey, type SilenceOptions } from "@/lib/audio/silence"
import { AudioToolLayout, describeAudio, DropZone, EngineNote, ProgressBar, SettingsPanel } from "./audio-tool-ui"
import { ExportActions } from "./trim-audio-page"

type Options = SilenceOptions & {
  format: AudioFormat
  bitrate: number
  /** Regions people chose to keep after all, by key. Cleared when the detection settings change. */
  kept: string[]
}

const DEFAULTS: Options = { ...SILENCE_DEFAULTS, format: "m4a", bitrate: 192_000, kept: [] }

/** Each cut crossfades over this long, so the joins don't click. */
const CROSSFADE = 0.01

/** Where the cuts go and what's left, from a clip's envelope and the settings. */
function planCuts(clip: Clip & { analysis: Analysis; probe: NonNullable<Clip["probe"]> }, options: Options) {
  const duration = clip.probe.duration
  const rate = clip.analysis.sampleRate
  const regions = detectSilence(clip.analysis.envelope, duration, options)
  const kept = new Set(options.kept)
  const marked = regions.map((region) => ({ ...region, active: !kept.has(spanKey(region)) }))
  const cuts = marked.filter((region) => region.active)
  const layout = sequence(spansToParts(keptSpans(duration, cuts), rate), { overlap: toFrames(CROSSFADE, rate) })
  const seconds = layout.frames / rate
  return { regions: marked, cuts, layout, seconds, saved: Math.max(0, duration - seconds), rate, channels: clip.analysis.channels, duration }
}

export function RemoveSilencePage({ route }: { route: WorkspaceRoute }) {
  const clips = useAudioClips("silence", { single: true })
  const [options, setOptionsState] = useToolMemory<Options>("audio-silence:options", DEFAULTS)
  const setOptions = (change: Partial<Options>, keepChoices = false) => {
    setOptionsState((current) => ({ ...current, ...change, ...(keepChoices ? {} : { kept: [] }) }))
    clips.setResult(null)
  }
  const clip = clips.ready[0] ?? null
  const plan = clip ? planCuts(clip, options) : null
  const limit = plan ? pcmLimitError(plan.seconds, plan.rate, plan.channels) : null
  const engine = clips.caps ? audioFormatPath(options.format, clips.caps) : null

  function toggle(index: number) {
    if (!plan) return
    const key = spanKey(plan.regions[index])
    setOptions({ kept: options.kept.includes(key) ? options.kept.filter((item) => item !== key) : [...options.kept, key] }, true)
  }

  function exportAudio() {
    if (!clip || !plan) return
    void clips.run(async (job, report) => {
      if (limit) throw new MediaJobError(limit)
      const { blob, path, seconds } = await renderToBlob(
        job,
        { frames: plan.layout.frames, channels: plan.channels, sampleRate: plan.rate, format: options.format, bitrate: options.bitrate },
        [{ file: clip.file, start: 0, end: plan.duration, sampleRate: plan.rate, placements: plan.layout.placements }],
        report,
      )
      const name = audioOutputName(clip.file.name, options.format, "no-silence")
      return { file: new File([blob], name, { type: blob.type }), path, seconds }
    })
  }

  return (
    <AudioToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<AudioWaveform className="size-5" aria-hidden="true" />} title="Silence">
          <Slider label="Quieter than" value={options.thresholdDb} min={-70} max={-20} step={1} suffix=" dB" hint="Raise it for noisy rooms; lower it if quiet words get cut." onChange={(thresholdDb) => setOptions({ thresholdDb })} />
          <Slider label="Pauses longer than" value={options.minSilence} min={0.1} max={3} step={0.05} suffix=" s" onChange={(minSilence) => setOptions({ minSilence })} />
          <Slider label="Keep around words" value={options.padding} min={0} max={0.5} step={0.01} suffix=" s" hint="Left in on each side of a cut, so speech doesn’t start or stop abruptly." onChange={(padding) => setOptions({ padding })} />
          <Segmented<AudioFormat>
            label="Save as"
            columns={3}
            value={options.format}
            options={AUDIO_FORMATS.map((value) => {
              const path = clips.caps ? audioFormatPath(value, clips.caps).path : "webcodecs"
              return { value, label: AUDIO_FORMAT_LABEL[value], disabled: !path, title: path ? undefined : "This browser can’t make this format" }
            })}
            onChange={(format) => setOptions({ format }, true)}
          />
          {!isLossless(options.format) && (
            <Segmented label="Bitrate" columns={3} value={String(options.bitrate)} options={BITRATE_PRESETS.map((value) => ({ value: String(value), label: `${value / 1000} kb/s` }))} onChange={(bitrate) => setOptions({ bitrate: Number(bitrate) }, true)} />
          )}
          <Note>Each cut is joined with a {CROSSFADE * 1000} ms crossfade, so there are no clicks.</Note>
          {engine && <EngineNote {...engine} />}
          <ExportActions
            clips={clips}
            verb={plan && plan.cuts.length ? `Remove ${plan.cuts.length} pause${plan.cuts.length === 1 ? "" : "s"}` : "Export"}
            onRun={exportAudio}
            disabled={!plan || !clips.caps || !plan.cuts.length || Boolean(limit)}
            limit={limit}
            summary={plan && (
              <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="silence-summary">
                {plan.cuts.length} of {plan.regions.length} pause{plan.regions.length === 1 ? "" : "s"} cut · <span className="font-medium text-foreground">{plan.saved.toFixed(1)} s shorter</span> ({formatTime(plan.duration, { tenths: true })} → {formatTime(plan.seconds, { tenths: true })})
              </p>
            )}
          />
        </SettingsPanel>
      }
    >
      <RecordingPanel clips={clips} plan={plan} onToggle={toggle} onAll={(cut) => setOptions({ kept: cut ? [] : (plan?.regions ?? []).map(spanKey) }, true)} />
    </AudioToolLayout>
  )
}

function RecordingPanel({ clips, plan, onToggle, onAll }: { clips: ReturnType<typeof useAudioClips>; plan: ReturnType<typeof planCuts> | null; onToggle: (index: number) => void; onAll: (cut: boolean) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clip = clips.clips[0] ?? null
  const choose = () => inputRef.current?.click()
  const { audioRef, playing, playhead, unplayable, play, stop } = useSelectionPlayer(clip?.file)
  const regions: WaveformRegion[] = plan?.regions ?? []

  return (
    <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="recording-heading" onDragOver={(event) => { if (clip) event.preventDefault() }} onDrop={(event) => { if (clip && event.dataTransfer.files.length) { event.preventDefault(); clips.add(event.dataTransfer.files) } }}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="recording-heading" className="text-[13px]/[18px] font-medium">Recording</h2>
          <p className="mt-1 truncate text-[12px]/[16px] text-muted-foreground">{clip ? describeAudio(clip.file, clip.probe) : "A talk, podcast or voice note. One at a time."}</p>
        </div>
        {clip && (
          <div className="flex gap-2">
            <ActionButton tone="secondary" size="md" onClick={clips.clear} disabled={clips.busy} aria-label="Remove the recording"><Trash2 className="size-4" aria-hidden="true" /> Remove</ActionButton>
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={clips.busy}><Upload className="size-4" aria-hidden="true" /> Replace</ActionButton>
          </div>
        )}
      </div>
      <input ref={inputRef} className="sr-only" type="file" accept={AUDIO_ACCEPT} aria-label="Choose audio files" tabIndex={-1} onChange={(event) => { if (event.target.files) clips.add(event.target.files); event.target.value = "" }} />
      {!clip ? (
        <div className="p-4 sm:p-5">
          <DropZone onChoose={choose} onFiles={(files) => clips.add(files)} title="Drop a recording here" hint="Pauses are found from its loudness and shown on the waveform. Videos work too." button="Choose audio" />
        </div>
      ) : clip.status === "failed" ? (
        <p className="m-5 flex items-start gap-2 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[12px]/[16px] text-destructive" role="alert" data-testid="clip-error"><CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {clip.error}</p>
      ) : !plan || clip.status !== "ready" ? (
        <div className="m-5 flex h-36 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border text-[12px]/[16px] text-muted-foreground">
          <span className="flex items-center"><LoaderCircle className="mr-2 size-3.5 animate-spin" aria-hidden="true" /> Listening for pauses…</span>
          <ProgressBar value={clip.progress} label={`Reading ${clip.file.name}`} className="max-w-48" />
        </div>
      ) : (
        <div className="space-y-3 p-3 sm:p-5" data-clip-status={clip.status}>
          <Waveform
            peaks={clip.analysis!.peaks}
            duration={plan.duration}
            label={`Waveform of ${clip.file.name}`}
            regions={regions}
            onToggleRegion={onToggle}
            regionLabel={(region, index) => `Pause ${index + 1}: ${formatTime(region.start, { tenths: true })} to ${formatTime(region.end, { tenths: true })}, ${(region.end - region.start).toFixed(1)} s, ${region.active ? "will be cut" : "kept"}`}
            playhead={playhead}
            onSeek={(seconds) => void play(seconds, plan.duration)}
            disabled={clips.busy}
          />
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton tone="secondary" size="md" disabled={unplayable} onClick={() => (playing ? stop() : void play(0, plan.duration))}>
              {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />} {playing ? "Stop" : "Play"}
            </ActionButton>
            {regions.length > 0 && (
              <>
                <ActionButton tone="secondary" size="md" onClick={() => onAll(true)} disabled={clips.busy}>Cut all</ActionButton>
                <ActionButton tone="secondary" size="md" onClick={() => onAll(false)} disabled={clips.busy}>Keep all</ActionButton>
              </>
            )}
          </div>
          <p className="text-[11px] leading-5 text-muted-foreground" data-testid="silence-count">
            {regions.length ? <>Found <span className="font-medium text-foreground">{regions.length} pause{regions.length === 1 ? "" : "s"}</span>, hatched where they’ll be cut. Click one (or focus it and press Enter) to keep it; kept pauses are outlined.</> : "No pauses found with these settings. Try a higher threshold or a shorter minimum."}
          </p>
          {unplayable && <Note>This browser can’t play this format here, but its pauses can still be cut.</Note>}
        </div>
      )}
      <audio ref={audioRef} className="hidden" />
    </section>
  )
}

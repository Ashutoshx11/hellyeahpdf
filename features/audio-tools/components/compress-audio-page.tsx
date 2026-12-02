"use client"

import * as React from "react"
import { AudioLines } from "lucide-react"

import { NumberField, Note, Segmented, Toggle } from "@/components/media-tools/controls"
import { MediaJobError } from "@/lib/media/model/errors"
import { formatBytes, sizeChange } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useAudioBatch, type AudioItem } from "../hooks/use-audio-batch"
import { analyseFile } from "../lib/pipeline"
import {
  AUDIO_FORMAT_LABEL, AUDIO_FORMATS, audioFormatPath, BITRATE_PRESETS, clampBitrate, COMPRESS_AUDIO_DEFAULTS, compressAudioJob, estimateAudioBytes, fixedRate, isLossless, keepsOriginal, LOUDNESS_TARGETS,
  type AudioFormat, type ChannelChoice, type CompressAudioOptions, type SampleRateChoice,
} from "../model/jobs"
import { normalisationGain } from "@/lib/audio/loudness"
import { AudioFilesPanel, BatchActions } from "./audio-files-panel"
import { AudioToolLayout, EngineNote, SettingsPanel } from "./audio-tool-ui"

function detail(item: AudioItem) {
  if (!item.output) return null
  if (item.keptOriginal) return <>No smaller in this format, so the original is kept ({formatBytes(item.file.size)}).</>
  return (
    <>
      {formatBytes(item.file.size)} → <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span> ({sizeChange(item.file.size, item.output.size)}) · {item.output.name}
      {item.gain !== undefined && <> · level {item.gain >= 0 ? "+" : "−"}{Math.abs(item.gain).toFixed(1)} dB</>}
    </>
  )
}

const RATES: { value: SampleRateChoice; label: string }[] = [
  { value: "keep", label: "Keep" }, { value: "48000", label: "48 kHz" }, { value: "44100", label: "44.1 kHz" },
  { value: "32000", label: "32 kHz" }, { value: "22050", label: "22 kHz" }, { value: "16000", label: "16 kHz" },
]

export function CompressAudioPage({ route }: { route: WorkspaceRoute }) {
  const batch = useAudioBatch("compress")
  const [options, setOptionsState] = useToolMemory<CompressAudioOptions>("audio-compress:options", COMPRESS_AUDIO_DEFAULTS)
  const setOptions = (change: Partial<CompressAudioOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const done = batch.finished
  const before = done.reduce((sum, item) => sum + item.file.size, 0)
  const after = done.reduce((sum, item) => sum + item.output!.size, 0)
  const engine = batch.caps ? audioFormatPath(options.format, batch.caps) : null
  const estimate = batch.selected?.probe ? estimateAudioBytes(options, batch.selected.probe) : null
  const lossless = isLossless(options.format)

  return (
    <AudioToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<AudioLines className="size-5" aria-hidden="true" />} title="Output">
          <Segmented<AudioFormat>
            label="Format"
            columns={3}
            value={options.format}
            options={AUDIO_FORMATS.map((value) => {
              const path = batch.caps ? audioFormatPath(value, batch.caps).path : "webcodecs"
              return { value, label: AUDIO_FORMAT_LABEL[value], disabled: !path, title: path ? undefined : "This browser can’t make this format" }
            })}
            onChange={(format) => setOptions({ format })}
          />
          {lossless ? (
            <Note>{options.format === "wav" ? "WAV is uncompressed: perfect quality, about 10 MB a minute in stereo." : "FLAC is lossless: the same sound as WAV in about half the space."}</Note>
          ) : (
            <div className="space-y-3">
              <Segmented
                label="Bitrate"
                columns={3}
                value={options.custom ? "custom" : String(options.bitrate)}
                options={[...BITRATE_PRESETS.map((value) => ({ value: String(value), label: `${value / 1000} kb/s` })), { value: "custom", label: "Custom" }]}
                onChange={(value) => setOptions(value === "custom" ? { custom: true } : { custom: false, bitrate: Number(value) })}
              />
              {options.custom && (
                <NumberField label="Custom bitrate" value={options.bitrate / 1000} min={8} max={320} suffix="kb/s" onChange={(kbps) => setOptions({ bitrate: clampBitrate((kbps ?? 128) * 1000) })} />
              )}
            </div>
          )}
          {fixedRate(options.format) ? (
            <Note>Opus always plays at 48 kHz, so there’s no sample rate to choose.</Note>
          ) : (
            <Segmented<SampleRateChoice> label="Sample rate" columns={3} value={options.sampleRate} options={RATES} onChange={(sampleRate) => setOptions({ sampleRate })} />
          )}
          <Segmented<ChannelChoice> label="Channels" value={options.channels} options={[{ value: "keep", label: "Keep" }, { value: "1", label: "Mono" }, { value: "2", label: "Stereo" }]} onChange={(channels) => setOptions({ channels })} />
          <Toggle label="Normalise loudness" description="Measures each file first, then sets its level so they all sound equally loud, without clipping." checked={options.normalise} onChange={(normalise) => setOptions({ normalise })} />
          {options.normalise && (
            <Segmented label="Loudness" columns={1} value={String(options.target)} options={LOUDNESS_TARGETS.map((target) => ({ value: String(target.value), label: target.label }))} onChange={(target) => setOptions({ target: Number(target) })} />
          )}
          {estimate !== null && batch.selected && (
            <p className="text-[11px] text-muted-foreground" data-testid="audio-estimate">{batch.selected.file.name}: {formatBytes(batch.selected.file.size)} now, about <span className="font-medium text-foreground">{formatBytes(estimate)}</span> after.</p>
          )}
          {engine && <EngineNote {...engine} />}
          <BatchActions
            batch={batch}
            verb="Convert"
            workingVerb="Converting"
            zipName="audio.zip"
            disabled={!batch.caps}
            onRun={() => void batch.run(async (item, job, report) => {
              let gain: number | undefined
              const share = options.normalise ? 0.5 : 0
              if (options.normalise) {
                const analysis = await analyseFile(job, item.file, item.probe, (value, stage) => report(value * share, stage === "analysing" ? "analysing" : stage))
                gain = normalisationGain(analysis.loudness, analysis.peak, options.target)
              }
              const planned = compressAudioJob(options, item.probe, item.file.name, gain)
              if ("error" in planned) throw new MediaJobError(planned.error)
              const result = await job.engine.run(item.file, planned.job, { onProgress: (progress) => report(share + (1 - share) * (progress.stage === "processing" ? progress.value : 0), progress.stage) })
              if (result.kind !== "transcode") return {}
              if (keepsOriginal(item.probe, options.format, item.file.size, result.blob.size, options)) return { output: item.file, keptOriginal: true, path: result.path }
              return { output: new File([result.blob], planned.name, { type: result.blob.type }), path: result.path, gain }
            })}
            summary={done.length > 0 && (
              <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="audio-total">
                Total {formatBytes(before)} → <span className="font-medium text-foreground">{formatBytes(after)}</span> ({sizeChange(before, after)}) for {done.length} file{done.length === 1 ? "" : "s"}
              </p>
            )}
          />
        </SettingsPanel>
      }
    >
      <AudioFilesPanel batch={batch} heading="Audio to convert" detail={detail} workingLabel="Converting" />
    </AudioToolLayout>
  )
}

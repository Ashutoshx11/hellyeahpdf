"use client"

import * as React from "react"
import { Music } from "lucide-react"

import { Note, Segmented } from "@/components/media-tools/controls"
import { formatBytes } from "@/lib/media/model/formats"
import { clampRange } from "@/lib/media/model/timing"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { AUDIO_DEFAULTS, AUDIO_FORMAT_LABEL, audioJob, formatPath, type AudioFormat, type AudioToolOptions } from "../model/jobs"
import { BatchActions, EngineNote, RangeFields, SettingsPanel, useBlobSource, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

const FORMATS: AudioFormat[] = ["m4a", "weba", "wav", "mp3"]
const BITRATES = [128_000, 192_000, 320_000] as const

function detail(item: VideoItem) {
  if (!item.output) return null
  return <>{item.output.name} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

function AudioResult({ file }: { file: File }) {
  const ref = useBlobSource<HTMLAudioElement>(file)
  return <audio ref={ref} controls aria-label={`Extracted audio: ${file.name}`} className="w-full" />
}

export function ExtractAudioPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("audio")
  const playerRef = React.useRef<HTMLVideoElement | null>(null)
  const [options, setOptionsState] = useToolMemory<AudioToolOptions>("video-audio:options", AUDIO_DEFAULTS)
  const setOptions = (change: Partial<AudioToolOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const engine = batch.caps ? formatPath(options.format, batch.caps, { withVideo: false }) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Music className="size-5" aria-hidden="true" />} title="Audio">
          <Segmented<AudioFormat>
            label="Save as"
            columns={2}
            value={options.format}
            options={FORMATS.map((value) => {
              const path = batch.caps ? formatPath(value, batch.caps, { withVideo: false }).path : "webcodecs"
              return { value, label: AUDIO_FORMAT_LABEL[value], disabled: !path, title: path ? undefined : "This browser can’t make this format" }
            })}
            onChange={(format) => setOptions({ format })}
          />
          {options.format !== "wav" && (
            <Segmented label="Bitrate" value={String(options.bitrate)} options={BITRATES.map((value) => ({ value: String(value), label: `${value / 1000} kb/s` }))} onChange={(bitrate) => setOptions({ bitrate: Number(bitrate) })} />
          )}
          <Note>{options.format === "wav"
            ? "WAV is uncompressed: perfect quality, about 10 MB a minute."
            : options.format === "mp3"
              ? "MP3 plays on everything. No browser can encode it, so it’s made with ffmpeg, which downloads once (about 10 MB)."
              : "When the video’s sound is already in this format it’s copied exactly, with no quality loss; the bitrate applies otherwise."}</Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Extract audio from" workingVerb="Extracting audio from" zipName="audio.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => audioJob(options, item.probe, item.range, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="Videos to take the sound from"
        detail={detail}
        workingLabel="Extracting"
        playerRef={playerRef}
        controls={(item) => item.probe && (
          <RangeFields
            range={clampRange(item.range, item.probe.duration)}
            duration={item.probe.duration}
            playerRef={playerRef}
            disabled={batch.running}
            onChange={(range) => { batch.patch(item.id, { range }); batch.reset(item.id) }}
          />
        )}
        result={(item) => item.output && <AudioResult file={item.output} />}
      />
    </VideoToolLayout>
  )
}

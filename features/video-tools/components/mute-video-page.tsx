"use client"

import * as React from "react"
import { VolumeX } from "lucide-react"

import { Note } from "@/components/media-tools/controls"
import { formatBytes } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { muteJob } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchActions, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output) return null
  return <>{item.output.name} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span> · no sound</>
}

export function MuteVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("mute")
  const silent = batch.items.filter((item) => item.probe && item.probe.video && !item.probe.audio).length

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<VolumeX className="size-5" aria-hidden="true" />} title="Remove sound">
          <Note>
            The sound track is taken out and the picture is kept exactly as it is. H.264 video is copied without
            re-encoding, so it takes seconds and loses nothing. WebM stays WebM; other formats are saved as MP4.
          </Note>
          {silent > 0 && <Note>{silent === 1 ? "One video has" : `${silent} videos have`} no sound already, so there’s nothing to remove.</Note>}
          <BatchActions batch={batch} verb="Mute" workingVerb="Muting" zipName="muted-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => muteJob(item.probe, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to mute" detail={detail} workingLabel="Muting" result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />} />
    </VideoToolLayout>
  )
}

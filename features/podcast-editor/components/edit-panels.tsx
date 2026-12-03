"use client"

import * as React from "react"
import { Download, Flag, Gauge, Play, Scissors, Trash2, Wand2 } from "lucide-react"

import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { formatTime } from "@/lib/media/model/formats"

import { addChapter, chaptersToJson, chaptersToText, removeChapter, setChapter } from "../model/chapters"
import {
  clipEnd, crossfadeWithNext, cutFromClip, deleteClip, DUCKING_LIMITS, fileStem, findClip, findTrack, GAIN_LIMITS, mixKey, nextClip,
  PROJECT_RATE, rename, replaceClipAsset, rippleDelete, setClip, setDucking, setMaster, setTrack, splitClip,
  type PodcastDocument,
} from "../model/document"
import { clipSilences, denoiseLimitError, SILENCE_DEFAULTS, totalSeconds, type SilenceOptions } from "../model/episode-tools"
import { formatLufs, masterGainFor, PEAK_CEILING, targetLufs, TARGET_LABEL, type LoudnessTarget } from "../model/loudness"
import { denoisePart, measureMix } from "../lib/jobs"
import type { PodcastEditor } from "../hooks/use-podcast-editor"
import { Choice, Facts, Hint, More, NumberBox, Panel, Slider, smallButton, TextBox, Toggle } from "./ui"

/* ------------------------------------------------------------------ clip */

export function ClipPanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const clip = editor.selectedClip ? findClip(doc, editor.selectedClip) : undefined
  const [silence, setSilence] = React.useState<SilenceOptions>(SILENCE_DEFAULTS)
  const [crossfade, setCrossfade] = React.useState(1)
  if (!clip) {
    return (
      <Panel title="Clip">
        <Hint>Select a clip on the timeline to change its level and fades, split it, remove its pauses or clean up its noise.</Hint>
        <Shortcuts />
      </Panel>
    )
  }
  const asset = doc.assets[clip.assetId]
  const state = editor.media[clip.assetId]
  const track = findTrack(doc, clip.trackId)
  const following = nextClip(doc, clip.id)
  const id = clip.id
  const busy = editor.task !== null
  const inside = editor.playhead > clip.start && editor.playhead < clipEnd(clip)
  const silences = state?.status === "ready" ? clipSilences(state.analysis.envelope, clip, silence) : []
  const denoiseError = denoiseLimitError(clip.duration)

  function removeSilence() {
    if (!silences.length) return editor.setNotice({ text: "No pauses that long and that quiet in this clip." })
    editor.commit((current) => cutFromClip(current, id, silences).doc)
    editor.setNotice({ text: `Removed ${silences.length} pause${silences.length === 1 ? "" : "s"}: ${totalSeconds(silences).toFixed(1)} s shorter.` })
  }

  async function reduceNoise() {
    const target = clip!
    const made = await editor.runTask("Noise reduction", async (signal, progress) => {
      const blob = await denoisePart(editor.worker(), target.assetId, target.offset, target.offset + target.duration, progress, signal)
      progress(0.97, "Reading the cleaned recording")
      const error = await editor.addRecording(blob, (current, assetId, analysis) => replaceClipAsset(current, target.id, assetId, {
        name: `${asset.name.replace(/\.[a-z0-9]+$/i, "")} (noise reduced).wav`,
        type: "audio/wav",
        duration: analysis.frames / PROJECT_RATE,
        channels: analysis.channels,
        bytes: blob.size,
        origin: "denoised",
      }))
      if (error) throw Object.assign(new Error(error), { name: "ProjectError" })
      return true
    }, "Noise reduction didn’t work on this clip.")
    if (made) editor.setNotice({ text: "Noise reduced. The clip now plays a cleaned, mono copy; Undo brings back the original." })
  }

  return (
    <>
      <Panel title="Clip">
        <p className="truncate text-[12px] text-muted-foreground" data-testid="clip-summary" title={asset?.name}>{asset?.name} · {track?.name} · {formatTime(clip.start, { tenths: true })}–{formatTime(clipEnd(clip), { tenths: true })}</p>
        <Slider label="Level" value={clip.gain} min={-24} max={GAIN_LIMITS.max} step={0.5} suffix=" dB" onChange={(gain) => editor.commit((current) => setClip(current, id, { gain }), `gain-${id}`)} />
        <div className="grid grid-cols-2 gap-2">
          <NumberBox label="Fade in" value={clip.fadeIn} min={0} max={clip.duration} suffix="s" onCommit={(fadeIn) => editor.commit((current) => setClip(current, id, { fadeIn }))} />
          <NumberBox label="Fade out" value={clip.fadeOut} min={0} max={clip.duration} suffix="s" onCommit={(fadeOut) => editor.commit((current) => setClip(current, id, { fadeOut }))} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={smallButton} disabled={!inside} title="Split at the playhead (S)" onClick={() => editor.commit((current) => splitClip(current, id, editor.playhead).doc)}><Scissors className="size-3.5" aria-hidden="true" /> Split</button>
          <button type="button" className={smallButton} title="Delete (Delete)" onClick={() => editor.commit((current) => deleteClip(current, id))}><Trash2 className="size-3.5" aria-hidden="true" /> Delete</button>
          <button type="button" className={smallButton} title="Delete and close the gap (Shift Delete)" onClick={() => editor.commit((current) => rippleDelete(current, id))}>Ripple delete</button>
        </div>
        <div className="flex items-end gap-2">
          <NumberBox label="Crossfade with next" value={crossfade} min={0.01} max={10} suffix="s" onCommit={setCrossfade} className="flex-1" />
          <button type="button" className={smallButton} disabled={!following} onClick={() => editor.commit((current) => crossfadeWithNext(current, id, crossfade))} title={following ? "Overlap the next clip on this track by this much" : "No clip after this one on its track"}>Crossfade</button>
        </div>
      </Panel>

      <Panel title="Remove silence">
        <Hint>{state?.status === "ready" ? `${silences.length} pause${silences.length === 1 ? "" : "s"} found, ${totalSeconds(silences).toFixed(1)} s in all. Cuts are joined with 10 ms fades; later clips on this track move up.` : "Waiting for the recording to be read…"}</Hint>
        <button type="button" className={smallButton} disabled={busy || state?.status !== "ready" || !silences.length} onClick={removeSilence}><Scissors className="size-3.5" aria-hidden="true" /> Remove pauses</button>
        <More id="silence" label="What counts as a pause">
          <div className="grid grid-cols-3 gap-2">
            <NumberBox label="Quieter than" value={silence.thresholdDb} min={-80} max={-10} step={1} suffix="dB" onCommit={(thresholdDb) => setSilence((value) => ({ ...value, thresholdDb }))} />
            <NumberBox label="Longer than" value={silence.minSilence} min={0.1} max={10} suffix="s" onCommit={(minSilence) => setSilence((value) => ({ ...value, minSilence }))} />
            <NumberBox label="Keep" value={silence.padding} min={0} max={1} step={0.05} suffix="s" onCommit={(padding) => setSilence((value) => ({ ...value, padding }))} />
          </div>
        </More>
      </Panel>

      <Panel title="Noise reduction">
        <Hint>Cleans steady background noise such as hum, hiss and fans with RNNoise. The clip then plays a mono copy; Undo brings back the original.</Hint>
        {denoiseError && <Hint tone="warn">{denoiseError}</Hint>}
        <button type="button" className={smallButton} disabled={busy || state?.status !== "ready" || Boolean(denoiseError)} onClick={() => void reduceNoise()}><Wand2 className="size-3.5" aria-hidden="true" /> Reduce noise</button>
      </Panel>
    </>
  )
}

/** Keys as small caps: "Ctrl Shift Z" is three keys. */
export function Keys({ keys }: { keys: string }) {
  return <span className="flex gap-1">{keys.split(" ").map((key) => <kbd key={key} className="min-w-5 rounded-md bg-foreground/[0.07] px-1.5 py-0.5 text-center font-sans text-[11px] leading-4 font-medium text-foreground">{key}</kbd>)}</span>
}

export const SHORTCUTS: [string, string][] = [
  ["Space", "Play or pause"], ["← →", "Move 1 s"], ["Shift ← →", "Move 5 s"], ["S", "Split at the playhead"], ["Delete", "Delete the clip"],
  ["Shift Delete", "Ripple delete"], ["Ctrl Z", "Undo"], ["Ctrl Shift Z", "Redo"], ["Esc", "Cancel a drag"],
]

export function Shortcuts() {
  const rows = SHORTCUTS
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
      {rows.map(([key, text]) => <React.Fragment key={key}><dt><Keys keys={key} /></dt><dd>{text}</dd></React.Fragment>)}
    </dl>
  )
}

/* ------------------------------------------------------------------ episode */

type Measurement = { key: string; channels: 1 | 2; loudness: number; peak: number; gain: number }

export function EpisodePanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const [target, setTarget] = React.useState<LoudnessTarget>("podcast")
  const [channels, setChannels] = React.useState<1 | 2>(doc.master.channels)
  const [measured, setMeasured] = React.useState<Measurement | null>(null)
  const key = mixKey(doc)
  const busy = editor.task !== null
  const lufs = targetLufs(target, channels)
  const stale = doc.master.mixKey !== null && doc.master.mixKey !== key
  const shown = measured && measured.key === key && measured.channels === channels && measured.gain === doc.master.gain ? measured : null

  async function measure(apply: boolean) {
    const result = await editor.runTask(apply ? "Normalising loudness" : "Measuring loudness", async (signal, progress) => {
      const { key: plan, frames } = await editor.mixReady()
      if (!frames) throw Object.assign(new Error("Add some audio first."), { name: "ProjectError" })
      return measureMix(editor.worker(), plan, frames, channels, progress, signal)
    }, "The loudness couldn’t be measured.")
    if (!result) return
    setMeasured({ key, channels, loudness: result.loudness, peak: result.peak, gain: doc.master.gain })
    if (!apply) return
    if (!Number.isFinite(result.loudness)) return editor.setNotice({ text: "The episode is silent, so there’s nothing to normalise.", error: true })
    const gain = masterGainFor(result.loudness, result.peak, doc.master.gain, lufs)
    editor.commit((current) => setMaster(current, { gain, target: lufs, measured: result.loudness, channels, mixKey: key }))
    const expected = result.loudness - doc.master.gain + gain
    editor.setNotice({ text: `Measured ${formatLufs(result.loudness)}; the episode level is now ${gain >= 0 ? "+" : ""}${gain.toFixed(1)} dB, for about ${formatLufs(expected)}${expected > lufs + 0.05 || expected < lufs - 0.05 ? ` (held back so peaks stay under ${PEAK_CEILING} dBFS)` : ""}.` })
  }

  return (
    <>
      <Panel title="Episode">
        <TextBox label="Title" value={doc.name} maxLength={120} onCommit={(name) => editor.commit((current) => rename(current, name))} />
      </Panel>

      <Panel title="Loudness">
        <Choice<LoudnessTarget> label="Target" value={target} onChange={setTarget}
          options={[{ value: "podcast", label: `Podcast (${channels === 1 ? "−19" : "−16"} LUFS)` }, { value: "streaming", label: TARGET_LABEL.streaming }]} />
        <Choice label="Measured as" value={String(channels)} onChange={(value) => setChannels(value === "1" ? 1 : 2)}
          options={[{ value: "2", label: "Stereo" }, { value: "1", label: "Mono" }]} />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={smallButton} disabled={busy || !doc.clips.length} onClick={() => void measure(true)}><Gauge className="size-3.5" aria-hidden="true" /> Normalise to {lufs} LUFS</button>
          <button type="button" className={smallButton} disabled={busy || !doc.clips.length} onClick={() => void measure(false)}>Measure</button>
        </div>
        <Facts data-testid="loudness-status">
          <p className="text-foreground">Episode level <span className="tabular-nums" data-testid="master-gain">{doc.master.gain >= 0 ? "+" : ""}{doc.master.gain.toFixed(2)} dB</span>{doc.master.target !== null && <> · normalised to {doc.master.target} LUFS</>}</p>
          {shown && <p data-testid="measured-loudness" data-lufs={shown.loudness.toFixed(2)}>Now measures <b>{formatLufs(shown.loudness)}</b>, highest sample {shown.peak > 0 ? (20 * Math.log10(shown.peak)).toFixed(1) : "−∞"} dBFS ({shown.channels === 1 ? "mono" : "stereo"}).</p>}
          {stale && <p className="text-amber-700 dark:text-amber-400">The mix has changed since it was normalised. Normalise again before exporting.</p>}
        </Facts>
        <More id="loudness" label="Level by hand and how it’s measured">
          <Slider label="Episode level by hand" value={doc.master.gain} min={-24} max={24} step={0.5} suffix=" dB"
            onChange={(gain) => editor.commit((current) => setMaster(current, { ...current.master, gain, target: null, measured: null, mixKey: null }), "master-gain")} />
          <Hint>Measured as integrated loudness per ITU-R BS.1770-4 (K-weighted, gated), on the whole mix as it will be exported. The level is held back so the highest sample stays at or under {PEAK_CEILING} dBFS; true (inter-sample) peak isn’t measured, so a lossy encode can still peak slightly higher.</Hint>
        </More>
      </Panel>

      <Panel title="Music ducking">
        <Toggle label="Lower music under voices" description="Music and effects tracks dip while anyone on a voice track speaks." checked={doc.ducking.enabled} onChange={(enabled) => editor.commit((current) => setDucking(current, { enabled }))} />
        {doc.ducking.enabled && (
          <>
            <Slider label="Amount" value={doc.ducking.amount} min={DUCKING_LIMITS.amount[0]} max={DUCKING_LIMITS.amount[1]} step={1} suffix=" dB" onChange={(amount) => editor.commit((current) => setDucking(current, { amount }), "duck-amount")} />
            <More id="ducking" label="Timing and threshold">
            <Slider label="Attack" value={doc.ducking.attack} min={0} max={2} step={0.05} suffix=" s" hint="How long the music takes to go down. It starts this early, so it’s down when the voice begins." onChange={(attack) => editor.commit((current) => setDucking(current, { attack }), "duck-attack")} />
            <Slider label="Release" value={doc.ducking.release} min={0} max={5} step={0.1} suffix=" s" onChange={(release) => editor.commit((current) => setDucking(current, { release }), "duck-release")} />
            <Slider label="Voice threshold" value={doc.ducking.threshold} min={DUCKING_LIMITS.threshold[0]} max={DUCKING_LIMITS.threshold[1]} step={1} suffix=" dB" onChange={(threshold) => editor.commit((current) => setDucking(current, { threshold }), "duck-threshold")} />
            <Slider label="Hold" value={doc.ducking.hold} min={0} max={2} step={0.05} suffix=" s" hint="Pauses shorter than this keep the music down between words." onChange={(hold) => editor.commit((current) => setDucking(current, { hold }), "duck-hold")} />
            </More>
          </>
        )}
      </Panel>

      <Panel title="Tracks">
        <ul className="space-y-3">
          {doc.tracks.map((track) => (
            <li key={track.id}>
              <Slider label={`${track.name} volume`} value={track.volume} min={-30} max={12} step={0.5} suffix=" dB" onChange={(volume) => editor.commit((current) => setTrack(current, track.id, { volume }), `volume-${track.id}`)} />
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------------ chapters */

export function ChaptersPanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const duration = editor.duration
  const save = (body: string, type: string, extension: string) => downloadPdfArtifact(new Blob([body], { type: `${type};charset=utf-8` }), `${fileStem(doc.name)}-chapters.${extension}`)
  return (
    <Panel title="Chapters" action={<button type="button" className={smallButton} onClick={() => editor.commit((current) => addChapter(current, editor.playhead).doc)}><Flag className="size-3.5" aria-hidden="true" /> Add at playhead</button>}>
      {!doc.chapters.length && <Hint>Chapters mark where topics start. They show on the timeline, export as a text list or Podcasting 2.0 JSON, and are written into MP3 files (ID3 chapters) that podcast apps show.</Hint>}
      <ol className="space-y-2" data-testid="chapter-list">
        {doc.chapters.map((chapter) => (
          <li key={chapter.id} className="flex items-end gap-1.5">
            <NumberBox label="At" value={chapter.time} min={0} max={Math.max(duration, chapter.time)} suffix="s" className="w-20 shrink-0" onCommit={(time) => editor.commit((current) => setChapter(current, chapter.id, { time }))} />
            <div className="min-w-0 flex-1"><TextBox label="Title" value={chapter.title} onCommit={(title) => editor.commit((current) => setChapter(current, chapter.id, { title }))} /></div>
            <button type="button" className={smallButton} aria-label={`Go to ${chapter.title}`} title="Go to" onClick={() => editor.seek(chapter.time)}><Play className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={smallButton} aria-label={`Remove ${chapter.title}`} title="Remove" onClick={() => editor.commit((current) => removeChapter(current, chapter.id))}><Trash2 className="size-3.5" aria-hidden="true" /></button>
          </li>
        ))}
      </ol>
      {doc.chapters.some((chapter) => chapter.time >= duration) && <Hint tone="warn">Chapters after the end of the episode are left out of exports.</Hint>}
      {doc.chapters.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={smallButton} onClick={() => save(chaptersToText(doc.chapters, duration), "text/plain", "txt")}><Download className="size-3.5" aria-hidden="true" /> TXT</button>
          <button type="button" className={smallButton} onClick={() => save(chaptersToJson(doc.chapters, duration), "application/json", "json")}><Download className="size-3.5" aria-hidden="true" /> JSON</button>
        </div>
      )}
    </Panel>
  )
}

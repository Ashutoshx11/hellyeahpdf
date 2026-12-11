/**
 * ffmpeg command lines for the editing jobs (the compatibility path): crop, transpose, hflip/vflip, scale and
 * pad (or a blurred copy behind), setpts and fps for timing, atempo for sound, concat to join. Built from the same
 * plans as the WebCodecs renderer (planEdit, planConcat), so both paths make the same frame and length. Pure.
 */

import { vp9Crf, x264Crf } from "./bitrate.ts"
import type { ConcatJob, EditAudioSettings, EditJob, EditVideoSettings } from "./edit-types.ts"
import { evenDown, safeColor, type FramePlan } from "./geometry.ts"
import type { MediaProbe } from "./types.ts"
import { atempoChain, EDIT_SAMPLE_RATE, planConcat, planEdit, type Segment } from "./video-edit.ts"

const seconds = (value: number) => value.toFixed(3)
const kbps = (bits: number) => `${Math.max(8, Math.round(bits / 1000))}k`
const whole = (value: number) => Math.max(0, Math.round(value))

/** The picture part of a plan as a filter chain from `input` to `output` labels. Unique `tag` keeps labels apart. */
export function layoutFilter(plan: FramePlan, input: string, output: string, tag = "0") {
  const { source, dest } = plan
  const steps = [`crop=${whole(source.width)}:${whole(source.height)}:${whole(source.x)}:${whole(source.y)}`]
  if (plan.rotate === 90) steps.push("transpose=clock")
  else if (plan.rotate === 270) steps.push("transpose=cclock")
  else if (plan.rotate === 180) steps.push("hflip", "vflip")
  if (plan.flipH) steps.push("hflip")
  if (plan.flipV) steps.push("vflip")
  const width = Math.min(plan.width, evenDown(dest.width))
  const height = Math.min(plan.height, evenDown(dest.height))
  const x = whole(Math.min(plan.width - width, dest.x))
  const y = whole(Math.min(plan.height - height, dest.y))
  if (!plan.background) return `[${input}]${[...steps, `scale=${plan.width}:${plan.height}`, "setsar=1"].join(",")}[${output}]`
  if (plan.background.kind === "color") {
    const color = safeColor(plan.background.color).replace("#", "0x")
    return `[${input}]${[...steps, `scale=${width}:${height}`, `pad=${plan.width}:${plan.height}:${x}:${y}:color=${color}`, "setsar=1"].join(",")}[${output}]`
  }
  // A blurred copy filling the frame behind the picture.
  const fg = `fg${tag}`, bg = `bg${tag}`, blurred = `bb${tag}`, scaled = `fs${tag}`
  return [
    `[${input}]${steps.join(",")},split=2[${fg}][${bg}]`,
    `[${bg}]scale=${plan.width}:${plan.height}:force_original_aspect_ratio=increase,crop=${plan.width}:${plan.height},boxblur=20:2[${blurred}]`,
    `[${fg}]scale=${width}:${height}[${scaled}]`,
    `[${blurred}][${scaled}]overlay=${x}:${y},setsar=1[${output}]`,
  ].join(";")
}

function videoEncoder(video: EditVideoSettings) {
  if (video.codec === "avc") {
    const rate = video.bitrate ? ["-b:v", kbps(video.bitrate), "-maxrate", kbps(video.bitrate * 1.5), "-bufsize", kbps(video.bitrate * 2)] : ["-crf", String(x264Crf(video.quality ?? 0.75))]
    return ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", ...rate]
  }
  const rate = video.bitrate ? ["-b:v", kbps(video.bitrate)] : ["-crf", String(vp9Crf(video.quality ?? 0.75)), "-b:v", "0"]
  return ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-pix_fmt", "yuv420p", ...rate]
}

function audioEncoder(audio: EditAudioSettings) {
  return ["-c:a", audio.codec === "opus" ? "libopus" : "aac", "-b:a", kbps(audio.bitrate ?? 128_000)]
}

const mp4Flags = (container: string) => (container === "mp4" ? ["-movflags", "+faststart"] : [])

/** Sound from input `index` (or silence) made exactly `duration` output seconds long, at the output's rate and layout. */
function audioChain(segment: Segment, index: number, output: string, duration: number, reverse = false) {
  const format = `aresample=${EDIT_SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo`
  if (segment.silent) return `anullsrc=r=${EDIT_SAMPLE_RATE}:cl=stereo,${format},atrim=duration=${seconds(duration)}[${output}]`
  const tempo = segment.speed !== 1 ? `,${atempoChain(segment.speed)}` : ""
  return `[${index}:a:0]asetpts=PTS-STARTPTS,${format}${tempo},apad,atrim=duration=${seconds(duration)}${reverse ? ",areverse" : ""}[${output}]`
}

/** The picture of input `index`: from its start, retimed, at the output rate, laid out, exactly `frames` long. */
function videoChain(segment: Segment, index: number, fps: number, output: string, reverse = false) {
  const retime = segment.speed === 1 ? "setpts=PTS-STARTPTS" : `setpts=(PTS-STARTPTS)/${segment.speed}`
  const laid = `l${index}`
  return [
    // ffmpeg's reverse holds every frame of the clip in memory; ffmpeg-edit.ts checks the clip is small enough.
    `[${index}:v:0]${retime},fps=${fps}${reverse ? ",reverse,setpts=PTS-STARTPTS" : ""}[t${index}]`,
    layoutFilter(segment.frame, `t${index}`, laid, String(index)),
    // A clip whose last frame comes early holds it, so the picture is never shorter than its sound.
    `[${laid}]format=yuv420p,tpad=stop=-1:stop_mode=clone,trim=end_frame=${segment.frames},setpts=PTS-STARTPTS[${output}]`,
  ].join(";")
}

const inputArgs = (segment: Segment, input: string) => ["-ss", seconds(segment.start), "-t", seconds(segment.end - segment.start), "-i", input]

/** One file, edited. A keyframe cut copies packets (ffmpeg starts it on the keyframe at or before the start). */
export function editArgs(job: EditJob, probe: MediaProbe, input: string, output: string) {
  const plan = planEdit(job, probe)
  const segment = plan.segments[0]
  const keepAudio = Boolean(job.audio && probe.audio)
  if (job.cut === "keyframe") {
    const sameAudio = keepAudio && probe.audio!.codec === job.audio!.codec
    const audio = keepAudio ? ["-map", "0:a:0", ...(sameAudio ? ["-c:a", "copy"] : audioEncoder(job.audio!))] : ["-an"]
    return [...inputArgs(segment, input), "-map_metadata", "-1", "-map", "0:v:0", "-c:v", "copy", ...audio, "-avoid_negative_ts", "make_zero", ...mp4Flags(job.container), output]
  }
  const graph = [videoChain(segment, 0, plan.fps, "v", job.reverse)]
  if (keepAudio) graph.push(audioChain(segment, 0, "a", plan.duration, job.reverse))
  return [
    ...inputArgs(segment, input), "-map_metadata", "-1", "-filter_complex", graph.join(";"),
    "-map", "[v]", ...videoEncoder(job.video), "-r", String(plan.fps),
    ...(keepAudio ? ["-map", "[a]", ...audioEncoder(job.audio!)] : ["-an"]),
    ...mp4Flags(job.container), output,
  ]
}

/** Several files joined: each laid into the same frame and rate, sound or silence for each, then concat. */
export function concatArgs(job: ConcatJob, probes: MediaProbe[], inputs: string[], output: string) {
  const plan = planConcat(job, probes)
  const args: string[] = []
  const graph: string[] = []
  const joined: string[] = []
  plan.segments.forEach((segment, index) => {
    args.push(...inputArgs(segment, inputs[index]))
    graph.push(videoChain(segment, index, plan.fps, `v${index}`))
    joined.push(`[v${index}]`)
    if (plan.hasAudio) {
      graph.push(audioChain(segment, index, `a${index}`, segment.frames / plan.fps))
      joined.push(`[a${index}]`)
    }
  })
  graph.push(`${joined.join("")}concat=n=${plan.segments.length}:v=1:a=${plan.hasAudio ? 1 : 0}${plan.hasAudio ? "[v][a]" : "[v]"}`)
  return [
    ...args, "-map_metadata", "-1", "-filter_complex", graph.join(";"),
    "-map", "[v]", ...videoEncoder(job.video), "-r", String(plan.fps),
    ...(plan.hasAudio ? ["-map", "[a]", ...audioEncoder(job.audio!)] : ["-an"]),
    ...mp4Flags(job.container), output,
  ]
}

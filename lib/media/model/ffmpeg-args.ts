/** ffmpeg command lines for each job, and reading what ffmpeg prints. Pure, so both are unit tested. */

import { scaledSize, vp9Crf, x264Crf } from "./bitrate.ts"
import { CONTAINER } from "./formats.ts"
import { MediaReadError } from "./errors.ts"
import { reshapesAudio } from "./paths.ts"
import type { AudioSettings, GifPlan, MediaJob, MediaProbe, TimeRange, VideoSettings } from "./types.ts"

/** ffmpeg's names for the codecs the engine writes, as its probe prints them. */
const FFMPEG_VIDEO_NAME = { avc: "h264", vp9: "vp9" } as const

const seconds = (value: number) => value.toFixed(3)
const kbps = (bits: number) => `${Math.max(8, Math.round(bits / 1000))}k`

/** -ss before -i seeks fast and, when re-encoding, exactly; -t is then the clip length. */
function rangeArgs(range: TimeRange | undefined, duration: number) {
  const start = range?.start ?? 0
  const end = range?.end ?? duration
  return {
    before: start > 0 ? ["-ss", seconds(start)] : [],
    after: end < duration - 0.001 ? ["-t", seconds(end - start)] : [],
  }
}

function videoArgs(video: VideoSettings, probe: MediaProbe) {
  const args: string[] = []
  const size = probe.video ? scaledSize(probe.video, video.maxShortSide) : null
  const resized = Boolean(size && probe.video && (size.width !== probe.video.width || size.height !== probe.video.height))
  if (video.copy && !resized && !video.bitrate && ([video.codec, FFMPEG_VIDEO_NAME[video.codec]] as string[]).includes(probe.video?.codec ?? "")) return ["-c:v", "copy"]
  if (video.codec === "avc") {
    args.push("-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p")
    if (video.bitrate) args.push("-b:v", kbps(video.bitrate), "-maxrate", kbps(video.bitrate * 1.5), "-bufsize", kbps(video.bitrate * 2))
    else args.push("-crf", String(x264Crf(video.quality ?? 0.7)))
  } else {
    // Realtime settings: libvpx in WebAssembly is otherwise far too slow to use.
    args.push("-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-pix_fmt", "yuv420p")
    if (video.bitrate) args.push("-b:v", kbps(video.bitrate))
    else args.push("-crf", String(vp9Crf(video.quality ?? 0.7)), "-b:v", "0")
  }
  if (resized && size) args.push("-vf", `scale=${size.width}:${size.height}`)
  return args
}

function audioArgs(audio: AudioSettings, probe: MediaProbe) {
  if (audio.copy && probe.audio?.codec === audio.codec && !reshapesAudio(audio)) return ["-c:a", "copy"]
  return [...audioEncoderArgs(audio.codec, audio.bitrate), ...reshapeArgs(audio)]
}

/** The encoder for an audio codec, with a bitrate for the lossy ones. */
export function audioEncoderArgs(codec: AudioSettings["codec"], bitrate?: number) {
  if (codec === "pcm-s16") return ["-c:a", "pcm_s16le"]
  if (codec === "flac") return ["-c:a", "flac"]
  const encoder = { aac: "aac", opus: "libopus", mp3: "libmp3lame" }[codec]
  return ["-c:a", encoder, "-b:a", kbps(bitrate ?? 128_000)]
}

/** Sample rate, channels and level. Opus only runs at 48 kHz (and a few lower rates), so ffmpeg picks for it. */
export function reshapeArgs(audio: Pick<AudioSettings, "codec" | "sampleRate" | "channels" | "gain">) {
  const args: string[] = []
  if (audio.sampleRate && audio.codec !== "opus") args.push("-ar", String(audio.sampleRate))
  if (audio.channels) args.push("-ac", String(audio.channels))
  if (audio.gain) args.push("-af", `volume=${audio.gain.toFixed(2)}dB`)
  return args
}

/** The file name ffmpeg writes, which also tells it the container. */
export function outputFile(container: keyof typeof CONTAINER) {
  return `output.${CONTAINER[container].extension}`
}

export function transcodeArgs(job: Extract<MediaJob, { kind: "transcode" }>, probe: MediaProbe, input: string, output: string) {
  const range = rangeArgs(job.range, probe.duration)
  const args = [...range.before, "-i", input, ...range.after, "-map_metadata", "-1"]
  if (job.video && probe.video) args.push("-map", "0:v:0", ...videoArgs(job.video, probe))
  else args.push("-vn")
  if (job.audio && probe.audio) args.push("-map", "0:a:0", ...audioArgs(job.audio, probe))
  else args.push("-an")
  if (job.container === "mp4" || job.container === "m4a") args.push("-movflags", "+faststart")
  args.push(output)
  return args
}

/** One pass with a palette made from the clip itself (palettegen), then mapped with light dithering. */
export function gifArgs(plan: GifPlan, input: string, output: string) {
  const filter = `fps=${plan.fps},scale=${plan.width}:${plan.height}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`
  return ["-ss", seconds(plan.start), "-t", seconds(plan.end - plan.start), "-i", input, "-filter_complex", filter, "-loop", String(plan.repeat), output]
}

/** One frame at `time` as PNG; the worker re-encodes it to the chosen format. */
export function frameArgs(time: number, input: string, output: string, maxWidth?: number) {
  const scale = maxWidth ? ["-vf", `scale='min(${maxWidth},iw)':-2`] : []
  return ["-ss", seconds(time), "-i", input, "-frames:v", "1", ...scale, "-f", "image2", output]
}

/* ------------------------------------------------------------ reading ffmpeg's log */

const CONTAINER_NAMES: [RegExp, string][] = [
  [/^mov,mp4/, "mp4"], [/^matroska,webm/, "mkv"], [/^avi/, "avi"], [/^flv/, "flv"], [/^asf/, "wmv"], [/^mpegts/, "ts"],
  [/^mpeg/, "mpg"], [/^ogg/, "ogg"], [/^mp3/, "mp3"], [/^wav/, "wav"], [/^gif/, "gif"], [/^3gp/, "3gp"],
]

const MIME_FOR: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm", avi: "video/x-msvideo", flv: "video/x-flv",
  wmv: "video/x-ms-wmv", ts: "video/mp2t", mpg: "video/mpeg", ogg: "video/ogg", mp3: "audio/mpeg", wav: "audio/wav", "3gp": "video/3gpp", gif: "image/gif",
}

const clock = (text: string) => {
  const [hours, minutes, rest] = text.split(":")
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(rest)
}

/**
 * What `ffmpeg -i file` printed about the file. Throws a message for people when ffmpeg couldn't read it.
 * `extension` breaks ties ffmpeg leaves open (it calls MP4 and MOV the same thing).
 */
export function parseProbeLog(log: string, size: number, extension = ""): MediaProbe {
  const input = log.match(/Input #0, ([^ ]+), from/)
  if (!input || /Invalid data found when processing input/.test(log)) throw new MediaReadError()
  const named = CONTAINER_NAMES.find(([pattern]) => pattern.test(input[1]))?.[1] ?? input[1].split(",")[0]
  const container = named === "mp4" && extension === "mov" ? "mov" : named === "mkv" && extension === "webm" ? "webm" : named

  const durationMatch = log.match(/Duration: (\d+:\d+:\d+(?:\.\d+)?)/)
  const duration = durationMatch ? clock(durationMatch[1]) : 0
  const bitrateMatch = log.match(/Duration:.*bitrate: (\d+) kb\/s/)
  const bitrate = bitrateMatch ? Number(bitrateMatch[1]) * 1000 : duration ? Math.round((size * 8) / duration) : 0

  let video: MediaProbe["video"] = null
  const videoLine = log.match(/Stream #0:\d+[^:]*: Video: ([^\n]+)/)
  // Cover art in audio files shows up as a one-frame video stream; it isn't a video.
  if (videoLine && !/\(attached pic\)/.test(videoLine[1])) {
    const codec = videoLine[1].match(/^([a-z0-9_]+)/)?.[1] ?? "unknown"
    const dimensions = videoLine[1].match(/, (\d{2,5})x(\d{2,5})[ ,]/)
    const fps = videoLine[1].match(/, ([\d.]+) fps/) ?? videoLine[1].match(/, ([\d.]+) tbr/)
    const rotation = Number(log.match(/rotation of (-?[\d.]+) degrees/)?.[1] ?? 0)
    const turned = Math.abs(Math.round(rotation)) % 180 === 90
    const width = Number(dimensions?.[1] ?? 0)
    const height = Number(dimensions?.[2] ?? 0)
    video = { codec, width: turned ? height : width, height: turned ? width : height, fps: fps ? Number(fps[1]) : null, rotation: ((Math.round(-rotation) % 360) + 360) % 360, decodable: false }
  }

  let audio: MediaProbe["audio"] = null
  const audioLine = log.match(/Stream #0:\d+[^:]*: Audio: ([^\n]+)/)
  if (audioLine) {
    const codec = audioLine[1].match(/^([a-z0-9_]+)/)?.[1] ?? "unknown"
    const rate = Number(audioLine[1].match(/(\d+) Hz/)?.[1] ?? 0)
    const layout = audioLine[1].match(/Hz, ([^,]+)/)?.[1] ?? ""
    const named: Record<string, number> = { mono: 1, stereo: 2, "2.1": 3, quad: 4, "5.0": 5, "5.1": 6, "6.1": 7, "7.1": 8 }
    const channels = named[layout.replace(/\(.*\)$/, "")] ?? Number(layout.match(/^(\d+) channels/)?.[1] ?? 2)
    audio = { codec, channels, sampleRate: rate, decodable: false }
  }
  if (!video && !audio) throw new MediaReadError()
  return { container, mimeType: MIME_FOR[container] ?? "application/octet-stream", duration, size, bitrate, video, audio, reader: "ffmpeg" }
}

/** "time=00:00:01.23" in a progress line, in seconds. */
export function parseProgressTime(line: string) {
  const match = line.match(/time=\s*(\d+:\d+:\d+(?:\.\d+)?)/)
  return match ? clock(match[1]) : null
}

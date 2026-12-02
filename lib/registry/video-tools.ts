import type { Tool } from "./types.ts"

const VIDEO_IN: Tool["inputs"] = ["video", "mp4", "webm", "mov"]

/**
 * Video Studio tools that work today. Each runs in a worker on the shared media engine (lib/media): WebCodecs
 * where the browser can, ffmpeg.wasm where it can't. Nothing is uploaded.
 */
export const videoTools: Tool[] = [
  { id: "compress-video", studio: "video", category: "video-convert", name: "Compress Video", description: "Make videos smaller to share, by quality or to a target size.", icon: "PiArrowsIn", route: "/tools/compress-video", inputs: VIDEO_IN, outputs: ["mp4", "webm", "zip"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["reduce size", "shrink video", "smaller mp4", "mb", "whatsapp", "email"], status: "available" },
  { id: "convert-video", studio: "video", category: "video-convert", name: "Convert Video", description: "Change videos to MP4 or WebM, from MOV, MKV, AVI and more.", icon: "PiArrowsClockwise", route: "/tools/convert-video", inputs: VIDEO_IN, outputs: ["mp4", "webm", "zip"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["mov to mp4", "mkv to mp4", "avi to mp4", "webm to mp4", "mp4 to webm", "format"], status: "available" },
  { id: "video-to-gif", studio: "video", category: "video-convert", name: "Video to GIF", description: "Turn a clip into a looping GIF, with the part, speed and size you choose.", icon: "PiGif", route: "/tools/video-to-gif", inputs: VIDEO_IN, outputs: ["gif"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["gif maker", "animated gif", "mp4 to gif", "clip to gif"], status: "available" },
  { id: "extract-audio", studio: "video", category: "video-convert", name: "Extract Audio", description: "Save the soundtrack of a video as M4A, WebM, WAV or MP3.", icon: "PiMusicNotes", route: "/tools/extract-audio", inputs: VIDEO_IN, outputs: ["audio", "m4a", "wav", "mp3", "zip"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["mp3 from video", "video to mp3", "rip audio", "soundtrack", "wav"], status: "available" },
  { id: "extract-frames", studio: "video", category: "video-convert", name: "Extract Frames", description: "Save stills from a video as PNG, JPG or WebP, one or many.", icon: "PiFilmStrip", route: "/tools/extract-frames", inputs: VIDEO_IN, outputs: ["image", "png", "jpg", "webp", "zip"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["screenshots", "stills", "thumbnail", "video to images", "video to jpg"], status: "available" },
]

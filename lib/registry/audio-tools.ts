import type { Tool } from "./types.ts"

const AUDIO_IN: Tool["inputs"] = ["audio", "mp3", "wav", "ogg", "m4a"]
const VIDEO_IN: Tool["inputs"] = ["video", "mp4", "webm", "mov"]
const MEDIA_IN: Tool["inputs"] = [...AUDIO_IN, ...VIDEO_IN]

/**
 * Audio Studio tools that work today. Compress & Convert, Trim & Merge and Remove Silence run on the shared media
 * engine (lib/media) with their own worker for the waveform and mixing, and take videos for their soundtrack. The
 * speech tools run Whisper (transformers.js on ONNX Runtime Web) and RNNoise in workers; only the Whisper model
 * files are downloaded, from Hugging Face, after the person agrees. Nothing the person adds is uploaded.
 */
export const audioTools: Tool[] = [
  { id: "compress-audio", studio: "audio", category: "audio-convert", name: "Compress & Convert Audio", description: "Smaller audio in MP3, M4A, OGG, WebM, WAV or FLAC, with loudness normalising.", icon: "PiArrowsClockwise", route: "/tools/compress-audio", inputs: MEDIA_IN, outputs: ["audio", "mp3", "m4a", "ogg", "wav", "zip"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["mp3", "wav to mp3", "m4a", "flac", "ogg", "convert audio", "reduce size", "bitrate", "normalize", "loudness", "mono"], status: "available" },
  { id: "trim-audio", studio: "audio", category: "audio-convert", name: "Trim & Merge Audio", description: "Cut clips on a waveform, fade them, and join several into one.", icon: "PiScissors", route: "/tools/trim-audio", inputs: MEDIA_IN, outputs: ["audio", "mp3", "m4a", "ogg", "wav"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: true, workflow: false, keywords: ["cut audio", "join audio", "combine mp3", "crossfade", "fade in", "fade out", "ringtone"], status: "available" },
  { id: "remove-silence", studio: "audio", category: "audio-convert", name: "Remove Silence", description: "Find the pauses in a recording and cut them, with smooth joins.", icon: "PiWaveform", route: "/tools/remove-silence", inputs: MEDIA_IN, outputs: ["audio", "mp3", "m4a", "ogg", "wav"], engine: ["webcodecs", "ffmpeg"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["pauses", "gaps", "dead air", "podcast", "tighten", "truncate silence"], status: "available" },
  { id: "speech-to-text", studio: "audio", category: "audio-enhance", name: "Speech to Text", description: "Transcribe recordings and videos into text with timestamps, on this device.", icon: "PiTextAlignLeft", route: "/tools/speech-to-text", inputs: [...AUDIO_IN, ...VIDEO_IN], outputs: ["text", "txt", "json"], engine: ["onnx"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["transcribe", "transcript", "whisper", "dictation", "srt", "vtt", "voice to text", "audio to text"], status: "available" },
  { id: "noise-reduction", studio: "audio", category: "audio-enhance", name: "Noise Reduction", description: "Clean background noise from voice recordings and compare before and after.", icon: "PiSpeakerHigh", route: "/tools/noise-reduction", inputs: AUDIO_IN, outputs: ["wav", "audio"], engine: ["rnnoise"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["denoise", "clean audio", "background noise", "rnnoise", "hiss", "voice"], status: "available" },
  { id: "auto-subtitles", studio: "video", category: "video-edit", name: "Automatic Subtitles", description: "Caption a video from its speech, edit the cues, and save SRT or WebVTT.", icon: "PiSubtitles", route: "/tools/auto-subtitles", inputs: VIDEO_IN, outputs: ["text"], engine: ["onnx"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["captions", "srt", "vtt", "webvtt", "subtitle", "closed captions", "whisper"], status: "available" },
]

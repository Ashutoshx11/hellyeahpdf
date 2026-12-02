import type { Tool } from "./types.ts"

const AUDIO_IN: Tool["inputs"] = ["audio", "mp3", "wav", "ogg", "m4a"]
const VIDEO_IN: Tool["inputs"] = ["video", "mp4", "webm", "mov"]

/**
 * Speech tools that work today. Whisper (transformers.js on ONNX Runtime Web) and RNNoise run in workers in the
 * browser. Only the Whisper model files are downloaded, from Hugging Face, after the person agrees; recordings
 * never leave the device.
 */
export const audioTools: Tool[] = [
  { id: "speech-to-text", studio: "audio", category: "audio-enhance", name: "Speech to Text", description: "Transcribe recordings and videos into text with timestamps, on this device.", icon: "PiTextAlignLeft", route: "/tools/speech-to-text", inputs: [...AUDIO_IN, ...VIDEO_IN], outputs: ["text", "txt", "json"], engine: ["onnx"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["transcribe", "transcript", "whisper", "dictation", "srt", "vtt", "voice to text", "audio to text"], status: "available" },
  { id: "noise-reduction", studio: "audio", category: "audio-enhance", name: "Noise Reduction", description: "Clean background noise from voice recordings and compare before and after.", icon: "PiSpeakerHigh", route: "/tools/noise-reduction", inputs: AUDIO_IN, outputs: ["wav", "audio"], engine: ["rnnoise"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["denoise", "clean audio", "background noise", "rnnoise", "hiss", "voice"], status: "available" },
  { id: "auto-subtitles", studio: "video", category: "video-edit", name: "Automatic Subtitles", description: "Caption a video from its speech, edit the cues, and save SRT or WebVTT.", icon: "PiSubtitles", route: "/tools/auto-subtitles", inputs: VIDEO_IN, outputs: ["text"], engine: ["onnx"], execution: "local", requires: ["web-workers", "webassembly"], batch: false, workflow: false, keywords: ["captions", "srt", "vtt", "webvtt", "subtitle", "closed captions", "whisper"], status: "available" },
]

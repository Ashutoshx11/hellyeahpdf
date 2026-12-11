import type { Tool } from "./types.ts"

/**
 * Product Studio tools that work today. The Demo Recorder records with the browser's own screen sharing and
 * MediaRecorder, then composes and exports on this device (canvas + WebCodecs in a worker). Nothing is uploaded.
 */
export const productTools: Tool[] = [
  { id: "screen-recorder", studio: "product", category: "product-capture", name: "Demo Recorder", description: "Record your screen, camera and voice, then add click effects, a styled cursor, zooms, a webcam bubble and captions. Export MP4 or GIF.", icon: "PiVideoCamera", route: "/tools/screen-recorder", inputs: ["none", "video", "mp4", "webm", "mov"], outputs: ["mp4", "gif"], engine: ["webcodecs", "canvas"], execution: "local", requires: ["web-workers", "webcodecs", "offscreen-canvas", "camera"], batch: false, workflow: false, keywords: ["screen recorder", "screen recording", "screen capture", "screencast", "click effects", "cursor highlight", "walkthrough", "demo video", "product demo", "zoom", "webcam overlay", "record tab", "record window", "gif demo", "tutorial"], status: "available" },
]

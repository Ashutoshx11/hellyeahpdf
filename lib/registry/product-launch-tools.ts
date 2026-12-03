import type { Tool } from "./types.ts"

/** Product Studio: launch videos and kinetic type, drawn and encoded in this tab; nothing is uploaded. */
export const productLaunchTools: Tool[] = [
  { id: "launch-video", studio: "product", category: "product-video", name: "Launch Video", description: "Cinematic product launch videos from templates: scenes, device frames, kinetic type and music.", icon: "PiRocketLaunch", route: "/tools/launch-video", inputs: ["image", "video", "audio"], outputs: ["mp4", "webm", "gif", "video"], engine: ["webcodecs", "canvas"], execution: "local", requires: ["webcodecs"], batch: false, workflow: false, keywords: ["trailer", "announcement", "promo video", "product video", "launch", "teaser", "app preview"], status: "available" },
  { id: "animated-typography", studio: "product", category: "product-video", name: "Animated Typography", description: "Feature announcements in moving type, with a transparent export for overlays.", icon: "PiTextAa", route: "/tools/animated-typography", inputs: ["none"], outputs: ["mp4", "webm", "gif", "video"], engine: ["webcodecs", "canvas"], execution: "local", requires: ["webcodecs"], batch: false, workflow: false, keywords: ["kinetic type", "text animation", "motion text", "title animation", "lower third", "transparent video"], status: "available" },
]

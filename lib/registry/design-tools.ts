import type { Tool } from "./types.ts"

/**
 * Screenshot Studio: one editor for screenshots, social and store graphics, text-only cards and code images. It draws with
 * Canvas 2D on the page and encodes video with WebCodecs; nothing is uploaded.
 */
export const designTools: Tool[] = [
  {
    id: "design-editor", studio: "design", category: "design-create", name: "Screenshot Editor",
    description: "Make screenshots beautiful and design social posts, store images, thumbnails, Open Graph and code images in one editor.",
    icon: "PiPaintBrush", route: "/tools/design-editor",
    inputs: ["none", "image", "png", "jpg", "webp", "avif", "gif", "bmp", "svg"], outputs: ["png", "jpg", "webp", "mp4", "webm", "gif", "zip"],
    engine: ["canvas", "webcodecs"], execution: "local", requires: [], batch: false, workflow: false,
    keywords: [
      "screenshot", "beautify screenshot", "pretty screenshot", "mockup", "browser frame", "device frame", "social graphic", "social post", "code image",
      "code screenshot", "snippet", "thumbnail", "youtube thumbnail", "og image", "open graph", "social card", "banner", "app store screenshot",
      "chrome web store", "product hunt", "template", "annotate", "arrow", "blur", "gradient background", "wallpaper",
    ],
    status: "available",
  },
]

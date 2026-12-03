import type { Tool } from "./types.ts"

/** Product Studio: Device Mockups. Frames screenshots on a canvas in this tab; nothing is uploaded. */
export const productMockupTools: Tool[] = [
  { id: "device-mockups", studio: "product", category: "product-capture", name: "Device Mockups", description: "Put screenshots in phone, tablet, laptop, monitor and browser frames on a clean background.", icon: "PiBrowser", route: "/tools/device-mockups", inputs: ["image", "png", "jpg", "webp"], outputs: ["png", "jpg", "webp", "image"], engine: ["canvas"], execution: "local", requires: [], batch: true, workflow: false, keywords: ["mockup", "device frame", "screenshot", "browser frame", "phone frame", "laptop", "product shot", "app store", "showcase"], status: "available" },
]

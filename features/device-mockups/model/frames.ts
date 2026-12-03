/**
 * The frames a screenshot can sit in, as offered in the picker. The geometry and drawing are shared with the
 * Screen Recorder in lib/graphics/device-frames.ts and re-exported here.
 */

import type { FrameId } from "../../../lib/graphics/device-frames.ts"

export { followsShot, frameGeometry, isBrowser, screenSize, type FrameGeometry, type FrameId, type RoundRect } from "../../../lib/graphics/device-frames.ts"

export const FRAMES: { id: FrameId; label: string; hint: string }[] = [
  { id: "browser-light", label: "Browser (light)", hint: "A window with an address bar you can edit." },
  { id: "browser-dark", label: "Browser (dark)", hint: "The same window, in dark." },
  { id: "laptop", label: "Laptop", hint: "A 16:10 screen on a thin base." },
  { id: "monitor", label: "Desktop monitor", hint: "A 16:9 display on a stand." },
  { id: "tablet", label: "Tablet", hint: "A 3:4 screen; turns sideways for wide shots." },
  { id: "phone", label: "Phone", hint: "A tall screen; turns sideways for wide shots." },
  { id: "card", label: "Plain card", hint: "Just the screenshot with rounded corners." },
]

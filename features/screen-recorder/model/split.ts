/**
 * Split-screen layouts: the screen and the camera side by side, or stacked (for 9:16), chosen per stretch on the
 * Camera lane; everywhere else the camera is the picture-in-picture bubble. Switching animates both boxes between
 * the two layouts.
 *
 * The block layout is adapted from OpenScreen's `computeCompositeLayout` (src/lib/compositeLayout.ts), Copyright (c)
 * 2025 Siddharth Vaddem and 2025-2026 OpenScreen contributors, MIT License (see NOTICE.md): the screen keeps its
 * aspect ratio, the camera shares its cross edge (same height beside it, same width under it), the camera's other
 * side is chosen so the block fills the padded frame but stays within 1.25× of square, and the whole block is
 * contain-fitted into the padded frame.
 */

import type { SplitLayout } from "./pieces.ts"
import { clamp, type ScreenProject } from "./project.ts"
import { sourceToProgram, type Segment } from "./timeline.ts"
import type { Rect } from "./zoom.ts"

export type { LayoutRegion, SplitLayout } from "./pieces.ts"

export const SPLIT_LABEL: Record<SplitLayout, string> = { side: "Side by side", stack: "Stacked" }
/** Seconds to move between the bubble and a split. */
export const LAYOUT_TRANSITION = 0.35
const GAP = 0.02
const SQUARE_TOLERANCE = 1.25

/** The screen's and camera's boxes for a split, inside the frame minus its padding. */
export function splitRects(layout: SplitLayout, padding: number, width: number, height: number, screenWidth: number, screenHeight: number): { screen: Rect; camera: Rect } {
  const pad = (clamp(padding, 0, 30) / 100) * Math.min(width, height)
  const roomW = Math.max(1, width - pad * 2)
  const roomH = Math.max(1, height - pad * 2)
  // Unit space: the screen is 1 wide.
  const h = screenWidth > 0 && screenHeight > 0 ? screenHeight / screenWidth : 9 / 16
  const row = layout === "side"
  const cross = row ? h : 1
  const room = roomW / roomH
  const fill = row ? room * h - 1 - GAP : 1 / room - h - GAP
  const along = Math.min(cross * SQUARE_TOLERANCE, Math.max(cross / SQUARE_TOLERANCE, fill))
  const blockW = row ? 1 + GAP + along : 1
  const blockH = row ? h : h + GAP + along
  const scale = Math.min(roomW / blockW, roomH / blockH)
  const x = (width - blockW * scale) / 2
  const y = (height - blockH * scale) / 2
  const screen = { x, y, width: scale, height: h * scale }
  const camera = row
    ? { x: x + (1 + GAP) * scale, y, width: along * scale, height: h * scale }
    : { x, y: y + (h + GAP) * scale, width: scale, height: along * scale }
  return { screen, camera }
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** The split at a program time and how far into it (0 = the bubble, 1 = fully split), or null outside every split stretch. */
export function splitAt(doc: Pick<ScreenProject, "cameraLayouts">, segs: Segment[], program: number): { layout: SplitLayout; mix: number } | null {
  for (const region of doc.cameraLayouts ?? []) {
    const start = sourceToProgram(segs, region.start)
    const end = sourceToProgram(segs, region.end)
    if (end <= start || program < start || program > end) continue
    const ramp = Math.min(LAYOUT_TRANSITION, (end - start) / 2)
    return { layout: region.layout, mix: ease(Math.min(1, (program - start) / ramp, (end - program) / ramp)) }
  }
  return null
}

export const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t })

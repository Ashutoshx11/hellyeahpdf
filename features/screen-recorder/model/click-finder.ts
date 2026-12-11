/**
 * "Suggest clicks": clicks guessed from the recording itself. A browser can't record where the mouse was, but the
 * mouse pointer is in the picture, and a click makes the screen react (a button lights up, a menu opens, a page
 * loads). The worker samples the recording about ten times a second as small greyscale frames and hands them here
 * one by one; each is compared with the one before:
 *
 * - The pointer: a tiny patch that changed (the pointer leaving one place and arriving at another). Where it was
 *   last seen is taken as where it is.
 * - A reaction: a bigger change, after a moment where the screen was still, with the pointer at rest since the
 *   frame before. Changes that come as the pointer arrives are hover effects, not clicks.
 *
 * Each reaction becomes a click where the pointer rests, just before the screen changed. With no pointer seen
 * lately, a small change (a button, a menu) is taken as clicked in its middle; a big one is skipped. These are
 * guesses: the editor says so and selects nothing, so each can be checked.
 */

import { CLICK_LENGTH, MIN_CLICK } from "./cursor.ts"
import { makeId, type ClickMark } from "./project.ts"

/** A click found in the recording: seconds into its file, and where (0–1 of the whole recording). */
export type FoundClick = { time: number; x: number; y: number }

/** Pixels that changed by more than this (of 255) count as changed. */
const THRESHOLD = 28
/** The frame is looked at in cells this many pixels square; a cell with 2 changed pixels is lit. */
const CELL = 4
/** A patch this small (cells, and cells across) is the pointer, or a blinking caret. */
const POINTER_CELLS = 6
const POINTER_SPAN = 4
/** A reaction lights at least this many cells outside the pointer. */
const REACTION_CELLS = 4
/** Seconds the pointer is remembered after it was last seen moving. */
const POINTER_MEMORY = 4
/** A change bigger than this share of the frame needs a known pointer to count. */
const SMALL_CHANGE = 0.2
/** The pointer rests at least this long (seconds) before a click; less, and a change is a hover. */
const REST = 0.09
/** Clicks closer than this (seconds) are one. */
const MIN_GAP = 0.35

type Patch = { cells: number; left: number; top: number; right: number; bottom: number; cx: number; cy: number }

/** The lit cells' connected patches (8-connected). */
function patches(lit: Uint8Array, columns: number, rows: number): Patch[] {
  const seen = new Uint8Array(lit.length)
  const found: Patch[] = []
  const stack: number[] = []
  for (let start = 0; start < lit.length; start++) {
    if (!lit[start] || seen[start]) continue
    seen[start] = 1
    stack.push(start)
    const patch: Patch = { cells: 0, left: columns, top: rows, right: 0, bottom: 0, cx: 0, cy: 0 }
    while (stack.length) {
      const at = stack.pop()!
      const x = at % columns
      const y = (at - x) / columns
      patch.cells++
      patch.cx += x
      patch.cy += y
      patch.left = Math.min(patch.left, x)
      patch.right = Math.max(patch.right, x)
      patch.top = Math.min(patch.top, y)
      patch.bottom = Math.max(patch.bottom, y)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue
          const next = ny * columns + nx
          if (lit[next] && !seen[next]) { seen[next] = 1; stack.push(next) }
        }
      }
    }
    patch.cx /= patch.cells
    patch.cy /= patch.cells
    found.push(patch)
  }
  return found
}

const isPointer = (patch: Patch) => patch.cells <= POINTER_CELLS && patch.right - patch.left < POINTER_SPAN && patch.bottom - patch.top < POINTER_SPAN

/** Feed it frames in time order (`add`), then read the clicks it found (`clicks`). */
export class ClickFinder {
  private previous: Uint8Array | null = null
  private previousTime = 0
  private columns: number
  private rows: number
  /** Where the pointer was last seen (0–1), and when it last moved. */
  private pointer: { x: number; y: number; time: number } | null = null
  private wasQuiet = true
  private found: FoundClick[] = []

  private width: number
  private height: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.columns = Math.ceil(width / CELL)
    this.rows = Math.ceil(height / CELL)
  }

  /** A greyscale frame (`width` × `height`, one byte a pixel) at `time` seconds. */
  add(time: number, grey: Uint8Array) {
    const previous = this.previous
    const previousTime = this.previousTime
    this.previous = grey
    this.previousTime = time
    if (!previous) return
    const counts = new Uint8Array(this.columns * this.rows)
    for (let y = 0; y < this.height; y++) {
      const row = ((y / CELL) | 0) * this.columns
      for (let x = 0; x < this.width; x++) {
        const index = y * this.width + x
        if (Math.abs(grey[index] - previous[index]) > THRESHOLD) {
          const cell = row + ((x / CELL) | 0)
          if (counts[cell] < 255) counts[cell]++
        }
      }
    }
    const lit = counts.map((count) => (count >= 2 ? 1 : 0))
    const all = patches(lit, this.columns, this.rows)
    const small = all.filter(isPointer)
    const big = all.filter((patch) => !isPointer(patch))
    const moved = small.length > 0
    if (moved) {
      // The pointer left one place and arrived at another: of the patches, the one farthest from where it was is new.
      const last = this.pointer
      const toFrame = (patch: Patch) => ({ x: (patch.cx + 0.5) / this.columns, y: (patch.cy + 0.5) / this.rows })
      const spots = small.map(toFrame)
      const next = last ? spots.reduce((best, spot) => (Math.hypot(spot.x - last.x, spot.y - last.y) > Math.hypot(best.x - last.x, best.y - last.y) ? spot : best)) : spots[0]
      this.pointer = { ...next, time }
    }
    const reaction = big.reduce((sum, patch) => sum + patch.cells, 0)
    const quiet = reaction < REACTION_CELLS
    if (!quiet && this.wasQuiet && !moved) this.react(big, time, previousTime)
    this.wasQuiet = quiet
  }

  private react(big: Patch[], time: number, previousTime: number) {
    const pointer = this.pointer && time - this.pointer.time <= POINTER_MEMORY ? this.pointer : null
    // Still moving a frame ago: what lit up as it arrived is a hover (whose change can swallow the pointer's own).
    if (pointer && previousTime - pointer.time < REST) return
    let spot: { x: number; y: number } | null = pointer
    if (!spot) {
      const left = Math.min(...big.map((patch) => patch.left))
      const right = Math.max(...big.map((patch) => patch.right)) + 1
      const top = Math.min(...big.map((patch) => patch.top))
      const bottom = Math.max(...big.map((patch) => patch.bottom)) + 1
      if (((right - left) * (bottom - top)) / (this.columns * this.rows) > SMALL_CHANGE) return
      spot = { x: (left + right) / 2 / this.columns, y: (top + bottom) / 2 / this.rows }
    }
    // The screen changed between the two frames; the click came a little before that.
    const at = Math.max(pointer?.time ?? previousTime, (previousTime + time) / 2 - 0.08, 0)
    const last = this.found.at(-1)
    if (last && at - last.time < MIN_GAP) return
    this.found.push({ time: round(at), x: round(Math.min(1, Math.max(0, spot.x))), y: round(Math.min(1, Math.max(0, spot.y))) })
  }

  clicks(): FoundClick[] {
    return [...this.found]
  }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** The found clicks that aren't already on the timeline (within half a second of one), inside `start`–`end`. */
export function newClicks(found: FoundClick[], existing: { start: number }[], start: number, end: number) {
  return found.filter((click) => click.time >= start && click.time <= end && !existing.some((other) => Math.abs(other.start - click.time) < 0.5))
}

/**
 * Found clicks as clicks for the timeline: moved to where their take sits on it (`base` seconds), and from the whole
 * recording to the part that shows after any crop (`shown`, 0–1 of the recording); a click outside it is left out.
 */
export function toClickMarks(found: FoundClick[], shown: { x: number; y: number; width: number; height: number }, base: number, end: number): ClickMark[] {
  return found.flatMap((click) => {
    const x = (click.x - shown.x) / shown.width
    const y = (click.y - shown.y) / shown.height
    const start = click.time + base
    if (x < 0 || x > 1 || y < 0 || y > 1 || start >= end - MIN_CLICK) return []
    return [{ id: makeId(), start: round(start), end: round(Math.min(end, start + CLICK_LENGTH)), x: round(x), y: round(y) }]
  })
}

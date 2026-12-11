/**
 * Clicks and the drawn cursor.
 *
 * A browser can't tell a page where the mouse is in another app or tab, so clicks are placed in the editor: each is a
 * moment on the timeline and a spot on the recording (0–1 of the recording as it shows, like a zoom's target). From
 * them the video gets click effects (a ripple, a ring, a pulse or a spotlight) and, if chosen, a drawn cursor that
 * glides from one click to the next and presses on each.
 *
 * Plain maths, no DOM: the preview, the export worker and the unit tests all use it.
 */

import { clamp, makeId, type ClickEffect, type ClickMark, type CursorKind, type CursorStyle, type Range, type Style, type ZoomRegion } from "./project.ts"
import { DEFAULT_ZOOM_SCALE, defaultRamp } from "./zoom.ts"

export const DEFAULT_CURSOR: CursorStyle = { kind: "none", size: 1.5, color: "#3b82f6", effect: "ripple", highlight: false }
export const MIN_CURSOR_SIZE = 0.5
export const MAX_CURSOR_SIZE = 3
/** How long a new click's effect lasts, seconds. */
export const CLICK_LENGTH = 1
export const MIN_CLICK = 0.2
export const MAX_CLICK = 4

export const CURSOR_KINDS: CursorKind[] = ["none", "arrow", "light", "dot", "touch"]
export const CURSOR_LABEL: Record<CursorKind, string> = { none: "Off", arrow: "Arrow", light: "Light", dot: "Dot", touch: "Touch" }
export const CLICK_EFFECTS: ClickEffect[] = ["none", "ripple", "ring", "pulse", "spotlight"]
export const EFFECT_LABEL: Record<ClickEffect, string> = { none: "None", ripple: "Ripple", ring: "Ring", pulse: "Pulse", spotlight: "Spotlight" }

/** The project's cursor settings; projects saved before clicks existed have none. */
export const cursorOf = (style: Pick<Style, "cursor">): CursorStyle => style.cursor ?? DEFAULT_CURSOR

/** The clicks in time order. */
export const sortClicks = (clicks: ClickMark[]) => [...clicks].sort((a, b) => a.start - b.start)

/** Seconds the cursor shows before the first click, and after the last. */
const LEAD = 0.9
const TAIL = 1.4
const FADE = 0.25
/** The cursor lands this long before the click, so the press is seen. */
const SETTLE = 0.08
const MOVE_MIN = 0.35
const MOVE_MAX = 0.9
const PRESS_DOWN = 0.07
const PRESS_UP = 0.18

/** Eases in and out (smootherstep). */
const ease = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

/** How far down the cursor is pressed at `time` (0 up, 1 fully down). */
function pressAt(clicks: ClickMark[], time: number) {
  let press = 0
  for (const click of clicks) {
    const dt = time - click.start
    if (dt < 0 || dt > PRESS_DOWN + PRESS_UP) continue
    press = Math.max(press, dt < PRESS_DOWN ? dt / PRESS_DOWN : 1 - (dt - PRESS_DOWN) / PRESS_UP)
  }
  return press
}

/** A point from `a` to `b`, curving a little to one side the way a hand moves a mouse. */
function travel(a: { x: number; y: number }, b: { x: number; y: number }, t: number) {
  const k = ease(t)
  const dx = b.x - a.x
  const dy = b.y - a.y
  const bend = 0.12 * Math.sin(Math.PI * k)
  return { x: a.x + dx * k - dy * bend, y: a.y + dy * k + dx * bend }
}

export type CursorPose = { x: number; y: number; press: number; opacity: number }

/**
 * Where the drawn cursor is at source time `time` (0–1 of the recording), how far it is pressed and how visible it
 * is; null when it isn't on screen. It comes in shortly before the first click, travels to each click just before it
 * happens, rests there until it's time to move to the next, and fades out after the last.
 */
export function cursorAt(clicks: ClickMark[], time: number): CursorPose | null {
  const list = sortClicks(clicks)
  if (!list.length) return null
  const first = list[0]
  const last = list[list.length - 1]
  const appear = first.start - LEAD
  const gone = last.start + TAIL
  if (time < appear || time > gone) return null
  const opacity = Math.min(1, (time - appear) / FADE, (gone - time) / FADE)
  const press = pressAt(list, time)
  if (time < first.start - SETTLE) {
    // In from below and to the right of the first click.
    const from = { x: clamp(first.x + 0.08, 0, 1), y: clamp(first.y + 0.12, 0, 1) }
    return { ...travel(from, first, (time - appear) / (LEAD - SETTLE)), press, opacity }
  }
  for (let index = 0; index < list.length - 1; index++) {
    const a = list[index]
    const b = list[index + 1]
    if (time >= b.start - SETTLE) continue
    const distance = Math.hypot(b.x - a.x, b.y - a.y)
    const move = Math.min(clamp(MOVE_MIN + distance * 0.9, MOVE_MIN, MOVE_MAX), Math.max(0.05, (b.start - a.start) * 0.7))
    const leave = b.start - SETTLE - move
    if (time <= leave) return { x: a.x, y: a.y, press, opacity }
    return { ...travel(a, b, (time - leave) / move), press, opacity }
  }
  return { x: last.x, y: last.y, press, opacity }
}

/** How far through its effect a click is at `time` (0–1), or null outside it. */
export function clickProgress(click: Range, time: number) {
  const length = click.end - click.start
  if (length <= 0 || time < click.start || time > click.end) return null
  return (time - click.start) / length
}

/** A new click at `time`, where the drawn cursor is then (or the middle when there are no clicks yet). */
export function makeClick(clicks: ClickMark[], time: number, end: number): ClickMark {
  const pose = cursorAt(clicks, time)
  return { id: makeId(), start: time, end: Math.max(time + MIN_CLICK, Math.min(end, time + CLICK_LENGTH)), x: round(pose?.x ?? 0.5), y: round(pose?.y ?? 0.5) }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** Clicks closer than this (seconds) share one zoom. */
const CLUSTER_GAP = 2.5
const ZOOM_BEFORE = 0.6
const ZOOM_AFTER = 1.4

/**
 * Zooms that follow the clicks: clicks close together share one zoom, aimed at their middle, from a little before
 * the first to a little after the last. Places that already have a zoom are left alone.
 */
export function zoomsForClicks(clicks: ClickMark[], existing: ZoomRegion[], trim: { start: number; end: number }): ZoomRegion[] {
  const groups: ClickMark[][] = []
  for (const click of sortClicks(clicks)) {
    if (click.start < trim.start || click.start > trim.end) continue
    const group = groups[groups.length - 1]
    const previous = group?.[group.length - 1]
    if (group && previous && click.start - previous.start <= CLUSTER_GAP) group.push(click)
    else groups.push([click])
  }
  const zooms: ZoomRegion[] = []
  for (const group of groups) {
    const start = Math.max(trim.start, group[0].start - ZOOM_BEFORE)
    const end = Math.min(trim.end, group[group.length - 1].start + ZOOM_AFTER)
    if (end - start < 0.5) continue
    const taken = [...existing, ...zooms].some((zoom) => zoom.start < end && zoom.end > start)
    if (taken) continue
    const x = group.reduce((sum, click) => sum + click.x, 0) / group.length
    const y = group.reduce((sum, click) => sum + click.y, 0) / group.length
    zooms.push({ id: makeId(), start, end, scale: DEFAULT_ZOOM_SCALE, x: round(x), y: round(y), easing: "smooth", ramp: defaultRamp(DEFAULT_ZOOM_SCALE) })
  }
  return zooms
}

/** Settings read from a saved project, each kept within range (absent or damaged ones fall back to the defaults). */
export function cleanCursor(raw: unknown): CursorStyle | undefined {
  if (typeof raw !== "object" || raw === null) return undefined
  const value = raw as Record<string, unknown>
  const kind = CURSOR_KINDS.includes(value.kind as CursorKind) ? (value.kind as CursorKind) : DEFAULT_CURSOR.kind
  const effect = CLICK_EFFECTS.includes(value.effect as ClickEffect) ? (value.effect as ClickEffect) : DEFAULT_CURSOR.effect
  const size = typeof value.size === "number" && Number.isFinite(value.size) ? clamp(value.size, MIN_CURSOR_SIZE, MAX_CURSOR_SIZE) : DEFAULT_CURSOR.size
  const color = typeof value.color === "string" && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : DEFAULT_CURSOR.color
  return { kind, size, color, effect, highlight: value.highlight === true }
}

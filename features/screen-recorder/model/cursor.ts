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

import { clamp, makeId, type ClickEffect, type ClickMark, type ClickSound, type CursorKind, type CursorStyle, type Range, type ScreenProject, type Style, type ZoomRegion } from "./project.ts"
import { sourceToProgram, type Segment } from "./timeline.ts"
import { DEFAULT_ZOOM_SCALE, defaultRamp } from "./zoom.ts"

export const DEFAULT_CURSOR: CursorStyle = { kind: "arrow", size: 1.5, color: "#3b82f6", effect: "ripple", highlight: false, sound: "mouse", volume: 0.7 }
export const MAX_CLICK_VOLUME = 1.5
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
export const CLICK_SOUNDS: ClickSound[] = ["none", "mouse", "soft"]
export const SOUND_LABEL: Record<ClickSound, string> = { none: "Off", mouse: "Mouse", soft: "Soft" }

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
  const sound = CLICK_SOUNDS.includes(value.sound as ClickSound) ? (value.sound as ClickSound) : DEFAULT_CURSOR.sound
  const volume = typeof value.volume === "number" && Number.isFinite(value.volume) ? clamp(value.volume, 0, MAX_CLICK_VOLUME) : DEFAULT_CURSOR.volume
  return { kind, size, color, effect, highlight: value.highlight === true, sound, volume }
}

/**
 * When each click is heard, in seconds of the finished video: clicks in a cut or a trimmed-off part are left out,
 * and none at all when the sound is off.
 */
export function clickSoundTimes(doc: Pick<ScreenProject, "clicks" | "style">, segs: Segment[]): number[] {
  if (cursorOf(doc.style).sound === "none" || cursorOf(doc.style).volume <= 0) return []
  return sortClicks(doc.clicks ?? []).flatMap((click) => (segs.some((segment) => click.start >= segment.sourceStart && click.start < segment.sourceEnd) ? [sourceToProgram(segs, click.start)] : []))
}

/**
 * A mouse click's sound at `rate` samples a second, peaking at 0.9: the press and, 75 ms later, a quieter
 * release. Each is a burst of noise that dies away in a few milliseconds over a short ringing tone (higher and
 * sharper for "mouse", lower and duller for "soft"). The noise is seeded, so the preview and the export play the
 * same samples. Made here rather than shipped as a file: nothing to license or download.
 */
export function clickSamples(sound: Exclude<ClickSound, "none">, rate: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.round(rate * 0.13))
  let seed = 0x2545f491
  const random = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return ((seed >>> 0) / 4294967296) * 2 - 1
  }
  const soft = sound === "soft"
  const tone = soft ? 1250 : 3400
  const decay = soft ? 0.0065 : 0.0032
  const smooth = soft ? 0.18 : 0.75
  for (const [at, level, pitch] of [[0, 1, 1], [0.075, 0.5, 1.18]] as const) {
    const start = Math.round(at * rate)
    let low = 0
    for (let index = 0; start + index < samples.length; index++) {
      const t = index / rate
      const envelope = Math.exp(-t / decay)
      if (envelope < 1e-4) break
      low += (random() - low) * smooth
      samples[start + index] += level * envelope * (0.6 * low + 0.4 * Math.sin(2 * Math.PI * tone * pitch * t))
    }
  }
  let peak = 0
  for (const value of samples) peak = Math.max(peak, Math.abs(value))
  if (peak > 0) for (let index = 0; index < samples.length; index++) samples[index] *= 0.9 / peak
  return samples
}

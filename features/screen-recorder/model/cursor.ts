/**
 * Clicks.
 *
 * A browser can't tell a page where the mouse is in another app or tab, so clicks are placed in the editor: each is a
 * moment on the timeline and a spot on the recording (0–1 of the recording as it shows, like a zoom's target). From
 * them the video gets a subtle ring (or a spotlight) where each click is, and a click sound. Your own cursor, if the
 * recording shows it, does the pointing.
 *
 * Plain maths, no DOM: the preview, the export worker and the unit tests all use it.
 */

import { clamp, makeId, type ClickEffect, type ClickMark, type ClickSound, type CursorStyle, type Range, type ScreenProject, type Style, type ZoomRegion } from "./project.ts"
import { sourceToProgram, type Segment } from "./timeline.ts"
import { DEFAULT_ZOOM_SCALE, defaultRamp } from "./zoom.ts"

export const DEFAULT_CURSOR: CursorStyle = { size: 1.2, effect: "subtle", sound: "mouse", volume: 0.7 }
export const MAX_CLICK_VOLUME = 1.5
export const MIN_CURSOR_SIZE = 0.5
export const MAX_CURSOR_SIZE = 3
/** How long a new click's effect lasts, seconds. */
export const CLICK_LENGTH = 1
export const MIN_CLICK = 0.2
export const MAX_CLICK = 4

export const CLICK_EFFECTS: ClickEffect[] = ["subtle", "spotlight", "none"]
export const EFFECT_LABEL: Record<ClickEffect, string> = { subtle: "Subtle", spotlight: "Spotlight", none: "None" }
export const CLICK_SOUNDS: ClickSound[] = ["mouse", "soft", "none"]
export const SOUND_LABEL: Record<ClickSound, string> = { none: "Off", mouse: "Mouse", soft: "Soft" }

/** The project's cursor settings; projects saved before clicks existed have none. */
export const cursorOf = (style: Pick<Style, "cursor">): CursorStyle => style.cursor ?? DEFAULT_CURSOR

/** The clicks in time order. */
export const sortClicks = (clicks: ClickMark[]) => [...clicks].sort((a, b) => a.start - b.start)

/** How far through its effect a click is at `time` (0–1), or null outside it. */
export function clickProgress(click: Range, time: number) {
  const length = click.end - click.start
  if (length <= 0 || time < click.start || time > click.end) return null
  return (time - click.start) / length
}

/** A new click at `time`, where the click before it is (or the middle when there's none before it). */
export function makeClick(clicks: ClickMark[], time: number, end: number): ClickMark {
  const before = sortClicks(clicks).filter((click) => click.start <= time).pop()
  return { id: makeId(), start: time, end: Math.max(time + MIN_CLICK, Math.min(end, time + CLICK_LENGTH)), x: round(before?.x ?? 0.5), y: round(before?.y ?? 0.5) }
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
  // Effects from the first version (ripples, rings, pulses) fall back to a subtle ring; the old pointer settings are dropped.
  const effect = CLICK_EFFECTS.includes(value.effect as ClickEffect) ? (value.effect as ClickEffect) : DEFAULT_CURSOR.effect
  const size = typeof value.size === "number" && Number.isFinite(value.size) ? clamp(value.size, MIN_CURSOR_SIZE, MAX_CURSOR_SIZE) : DEFAULT_CURSOR.size
  const sound = CLICK_SOUNDS.includes(value.sound as ClickSound) ? (value.sound as ClickSound) : DEFAULT_CURSOR.sound
  const volume = typeof value.volume === "number" && Number.isFinite(value.volume) ? clamp(value.volume, 0, MAX_CLICK_VOLUME) : DEFAULT_CURSOR.volume
  return { size, effect, sound, volume }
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

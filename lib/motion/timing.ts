/**
 * Scene timing for Launch Video: scenes play end to end, and each transition overlaps the end of one scene with the
 * start of the next. Plus the music fit: a song cut, looped and faded to the video's length (no beat detection).
 * Pure maths, unit tested, shared by the preview, the timeline and the export.
 */

import { clamp01 } from "./easing.ts"
import type { Transition } from "./project.ts"

export type Timed = { duration: number; transition: Transition }

export const MIN_SCENE = 1
export const MAX_SCENE = 20

/** The overlap into scene `index`: none for the first scene or a cut, and never more than half of either scene. */
export function overlapInto(scenes: readonly Timed[], index: number, transitionLength: number) {
  if (index <= 0 || index >= scenes.length || scenes[index].transition === "cut") return 0
  return Math.max(0, Math.min(transitionLength, scenes[index - 1].duration / 2, scenes[index].duration / 2))
}

/** When each scene starts, in seconds from the start of the video. */
export function sceneStarts(scenes: readonly Timed[], transitionLength: number) {
  const starts: number[] = []
  let at = 0
  scenes.forEach((scene, index) => {
    at -= overlapInto(scenes, index, transitionLength)
    starts.push(at)
    at += scene.duration
  })
  return starts
}

export function totalDuration(scenes: readonly Timed[], transitionLength: number) {
  if (!scenes.length) return 0
  const starts = sceneStarts(scenes, transitionLength)
  return starts[starts.length - 1] + scenes[scenes.length - 1].duration
}

export type ActiveScene = { index: number; local: number }

/**
 * What's on screen at time `t`: the scene, and during a transition the outgoing scene underneath (`from`) with the
 * transition's progress (0 just started, 1 done).
 */
export type Moment = { scene: ActiveScene; from: ActiveScene | null; progress: number }

export function momentAt(scenes: readonly Timed[], transitionLength: number, t: number): Moment | null {
  if (!scenes.length) return null
  const starts = sceneStarts(scenes, transitionLength)
  const end = starts[starts.length - 1] + scenes[scenes.length - 1].duration
  const time = Math.min(Math.max(0, t), Math.max(0, end - 1e-6))
  let index = 0
  for (let i = scenes.length - 1; i >= 0; i--) if (time >= starts[i]) { index = i; break }
  const local = time - starts[index]
  const overlap = overlapInto(scenes, index, transitionLength)
  if (overlap > 0 && local < overlap) {
    return { scene: { index, local }, from: { index: index - 1, local: time - starts[index - 1] }, progress: clamp01(local / overlap) }
  }
  return { scene: { index, local }, from: null, progress: 1 }
}

/** Splits `total` seconds evenly over the scenes (keeping each within limits), for fitting a video to a length. */
export function fitScenes<T extends Timed>(scenes: readonly T[], total: number, transitionLength: number): T[] {
  if (!scenes.length) return []
  const current = totalDuration(scenes, transitionLength)
  if (current <= 0) return [...scenes]
  const overlaps = scenes.reduce((sum, _, index) => sum + overlapInto(scenes, index, transitionLength), 0)
  const factor = (total + overlaps) / (current + overlaps)
  return scenes.map((scene) => ({ ...scene, duration: Math.round(Math.min(MAX_SCENE, Math.max(MIN_SCENE, scene.duration * factor)) * 10) / 10 }))
}

/* ------------------------------------------------------------- music */

/** Seconds the song crossfades into itself when it's shorter than the video and loops. */
export const LOOP_CROSSFADE = 1.5

export type MusicPiece = { at: number; from: number; length: number; fadeIn: number; fadeOut: number }

/**
 * How a song of `songLength` seconds, started `offset` seconds in, covers `videoLength`: one piece when it's long
 * enough, or loops that crossfade into each other. The video's own fade-in and fade-out are applied on top.
 */
export function planMusic(songLength: number, videoLength: number, offset: number): MusicPiece[] {
  if (!(songLength > 0) || !(videoLength > 0)) return []
  const start = Math.min(Math.max(0, offset), Math.max(0, songLength - 1))
  const first = songLength - start
  if (first >= videoLength) return [{ at: 0, from: start, length: videoLength, fadeIn: 0, fadeOut: 0 }]
  const pieces: MusicPiece[] = []
  const crossfade = Math.min(LOOP_CROSSFADE, songLength / 4)
  let at = 0
  let from = start
  while (at < videoLength - 1e-6) {
    const available = songLength - from
    const length = Math.min(available, videoLength - at)
    const last = at + length >= videoLength - 1e-6
    pieces.push({ at, from, length, fadeIn: pieces.length ? crossfade : 0, fadeOut: last ? 0 : crossfade })
    if (last) break
    at += length - crossfade
    from = 0
  }
  return pieces
}

/** The overall level at `t`: fades in from 0 over `fadeIn` and out to 0 at the end over `fadeOut`. */
export function musicEnvelope(t: number, videoLength: number, fadeIn: number, fadeOut: number) {
  const up = fadeIn > 0 ? clamp01(t / fadeIn) : 1
  const down = fadeOut > 0 ? clamp01((videoLength - t) / fadeOut) : 1
  return Math.min(up, down)
}

/**
 * Mixes the song into a buffer `videoLength` seconds long at the song's rate: the pieces from `planMusic`,
 * equal-power crossfades between loops, the envelope and the volume. Channels are the song's.
 */
export function renderMusic(channels: readonly Float32Array[], sampleRate: number, videoLength: number, options: { offset: number; volume: number; fadeIn: number; fadeOut: number }) {
  const songLength = (channels[0]?.length ?? 0) / sampleRate
  const total = Math.max(0, Math.round(videoLength * sampleRate))
  const out = channels.map(() => new Float32Array(total))
  for (const piece of planMusic(songLength, videoLength, options.offset)) {
    const begin = Math.round(piece.at * sampleRate)
    const source = Math.round(piece.from * sampleRate)
    const count = Math.min(Math.round(piece.length * sampleRate), total - begin)
    for (let i = 0; i < count; i++) {
      const local = i / sampleRate
      let gain = 1
      if (piece.fadeIn > 0 && local < piece.fadeIn) gain *= Math.sin((local / piece.fadeIn) * (Math.PI / 2))
      const left = piece.length - local
      if (piece.fadeOut > 0 && left < piece.fadeOut) gain *= Math.sin((Math.max(0, left) / piece.fadeOut) * (Math.PI / 2))
      for (let c = 0; c < channels.length; c++) out[c][begin + i] += (channels[c][source + i] ?? 0) * gain
    }
  }
  const volume = Math.max(0, Math.min(1, options.volume))
  for (let i = 0; i < total; i++) {
    const gain = volume * musicEnvelope(i / sampleRate, videoLength, options.fadeIn, options.fadeOut)
    for (const channel of out) channel[i] *= gain
  }
  return out
}

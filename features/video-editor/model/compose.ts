/**
 * What the picture and the sound are at timeline time t: the compositing plan. The preview and the export worker both
 * draw from this plan with the same renderer (render/draw.ts), so a frame looks the same in both; the export's sound
 * mix uses the same gains.
 *
 * Fades ramp a clip's opacity and volume linearly from 0 at its edge. Transitions are centred on the cut between two
 * adjacent clips on a track:
 *   - crossfade, duration d: the outgoing clip runs on for d/2 past its end (holding its last frame if the source
 *     runs out) and the incoming one starts d/2 early; the incoming picture is drawn over the outgoing one with an
 *     opacity rising linearly from 0 to 1, and the sounds cross over the same way.
 *   - dip, duration d: black covers the track (and everything under it) rising to full over the last d/2 of the
 *     outgoing clip and falling back over the first d/2 of the incoming one; the sound dips with it.
 *   - zoom, duration d: timed like a crossfade; the outgoing picture rushes in towards the frame's middle (up to
 *     ZOOM_THROUGH_OUT×, speeding up) while the incoming one dissolves in over it, settling from ZOOM_THROUGH_IN× to 1×.
 *
 * Clips' keyframes (Ken Burns moves) add to their position and multiply their scale. Zoom regions move a camera over
 * the pictures (media layers; titles and dips stay where they are): the plan carries the camera's transform, which the
 * renderer applies to every picture.
 */

import { cameraAt, cameraTransform, ease, levelsAt, motionAt, scaleLerp } from "../../../lib/media/model/motion.ts"
import {
  adjacentBefore, clamp, clipEnd, EPSILON,
  type Clip, type Crop, type MediaClip, type TextClip, type Track, type Transition, type VideoProject,
} from "./document.ts"

export type Rect = { x: number; y: number; width: number; height: number }

export type MediaLayer = {
  type: "media"
  clipId: string
  assetId: string
  kind: "video" | "image"
  /** Source seconds to show (videos). */
  sourceTime: number
  /** Part of the source picture, in its pixels. */
  source: Rect
  /** Centre and size in project pixels, before turning. */
  cx: number
  cy: number
  width: number
  height: number
  rotation: number
  opacity: number
}

export type TextLayer = {
  type: "text"
  clipId: string
  text: string
  font: TextClip["font"]
  bold: boolean
  /** Font size in project pixels (size × scale). */
  size: number
  color: string
  box: string | null
  boxOpacity: number
  cx: number
  cy: number
  rotation: number
  opacity: number
}

/** A flat colour over the whole frame (a dip to black). */
export type FillLayer = { type: "fill"; color: string; opacity: number }

export type Layer = MediaLayer | TextLayer | FillLayer

/** A point p of the frame (project pixels) is drawn at p × scale + (x, y). */
export type Camera = { scale: number; x: number; y: number }
export const NO_CAMERA: Camera = { scale: 1, x: 0, y: 0 }

export type FramePlan = { time: number; width: number; height: number; background: string; wallpaper: string | null; layers: Layer[]; camera: Camera }

export const ZOOM_THROUGH_OUT = 2.6
export const ZOOM_THROUGH_IN = 1.35

/** One clip's state at a time on its track. */
export type ActiveClip = {
  clip: Clip
  track: Track
  /** Picture opacity from fades and transitions (before the clip's own opacity). */
  visibility: number
  /** Sound level from volume, fades and transitions; 0 on muted tracks. */
  gain: number
  /** Black drawn over the track after this clip, 0–1 (dip transitions). */
  dim: number
  /** Source seconds (unclamped; may be before 0 or past the end in a crossfade's run-on). */
  sourceTime: number
  /** Scale about the frame's middle from a zoom transition; 1 otherwise. */
  zoom: number
}

/** Transitions where both clips show at once around the cut. */
const overlaps = (transition: Transition | null) => transition?.kind === "crossfade" || transition?.kind === "zoom"

const transitionOf = (clip: Clip | undefined, before: Clip | null): Transition | null => (clip?.transition && before ? clip.transition : null)

/** Linear 0→1 between a and b. */
const ramp = (t: number, a: number, b: number) => (b - a <= EPSILON ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a), 0, 1))

/** Fade-in and fade-out factor of a clip at `local` seconds into it. */
export function fadeFactor(clip: Pick<Clip, "duration" | "fadeIn" | "fadeOut">, local: number) {
  const at = clamp(local, 0, clip.duration)
  let factor = 1
  if (clip.fadeIn > 0) factor = Math.min(factor, at / clip.fadeIn)
  if (clip.fadeOut > 0) factor = Math.min(factor, (clip.duration - at) / clip.fadeOut)
  return clamp(factor, 0, 1)
}

/** The timeline span a clip covers, including a crossfade's run-on either side. */
export function clipSpan(track: Track, index: number) {
  const clip = track.clips[index]
  const into = transitionOf(clip, adjacentBefore(track, index))
  const next = track.clips[index + 1]
  const out = next ? transitionOf(next, adjacentBefore(track, index + 1)) : null
  const from = clip.start - (overlaps(into) ? into!.duration / 2 : 0)
  const to = clipEnd(clip) + (overlaps(out) ? out!.duration / 2 : 0)
  return { from, to, into, out }
}

/** Every clip on a track that shows (or sounds) at time t, in drawing order. */
export function activeOnTrack(track: Track, t: number): ActiveClip[] {
  const found: ActiveClip[] = []
  for (let index = 0; index < track.clips.length; index++) {
    const clip = track.clips[index]
    if (clip.start - 10 > t) break
    const { from, to, into, out } = clipSpan(track, index)
    if (!(t >= from - EPSILON / 10 && t < to)) continue
    const start = clip.start
    const end = clipEnd(clip)
    let visibility = fadeFactor(clip, t - start)
    let sound = visibility
    let dim = 0
    let zoom = 1
    if (into) {
      const half = into.duration / 2
      if (into.kind === "crossfade") {
        const p = ramp(t, start - half, start + half)
        visibility *= p
        sound *= p
      } else if (into.kind === "zoom") {
        const p = ramp(t, start - half, start + half)
        visibility *= ease("smooth", p)
        sound *= p
        zoom *= scaleLerp(ZOOM_THROUGH_IN, 1, ease("ease", p))
      } else if (t < start + half) {
        dim = Math.max(dim, 1 - ramp(t, start, start + half))
        sound *= ramp(t, start, start + half)
      }
    }
    if (out) {
      const half = out.duration / 2
      if (out.kind === "crossfade" || out.kind === "zoom") {
        // The picture stays: the next clip is drawn over it. The sound crosses over.
        const p = ramp(t, end - half, end + half)
        sound *= 1 - p
        if (out.kind === "zoom") zoom *= scaleLerp(1, ZOOM_THROUGH_OUT, p * p)
      } else if (t >= end - half) {
        dim = Math.max(dim, ramp(t, end - half, end))
        sound *= 1 - ramp(t, end - half, end)
      }
    }
    const media = clip.kind === "video" || clip.kind === "audio"
    const volume = clip.kind === "text" ? 0 : clip.kind === "image" ? 0 : clip.volume
    found.push({
      clip,
      track,
      visibility,
      gain: track.muted ? 0 : sound * volume * (clip.kind === "video" || clip.kind === "audio" ? levelsAt(clip.motion, t - start).volume : 1),
      dim,
      sourceTime: media ? (clip as MediaClip).offset + (t - start) * (clip as MediaClip).speed : 0,
      zoom,
    })
  }
  return found
}

/** Turns crop fractions into a rectangle of the source picture. */
export function cropRect(width: number, height: number, crop: Crop): Rect {
  const x = width * crop.left
  const y = height * crop.top
  return { x, y, width: Math.max(1, width * (1 - crop.left - crop.right)), height: Math.max(1, height * (1 - crop.top - crop.bottom)) }
}

/** Where a (cropped) picture lands: fitted inside the frame at scale 1, then scaled and moved by its transform. */
export function placePicture(frame: { width: number; height: number }, source: Rect, transform: MediaClip["transform"]) {
  const fit = Math.min(frame.width / source.width, frame.height / source.height)
  return {
    cx: frame.width / 2 + transform.x,
    cy: frame.height / 2 + transform.y,
    width: source.width * fit * transform.scale,
    height: source.height * fit * transform.scale,
  }
}

/** Scales a layer's centre and size about the frame's middle (a zoom transition). */
function zoomAbout(frame: { width: number; height: number }, place: { cx: number; cy: number; width: number; height: number }, zoom: number) {
  if (zoom === 1) return place
  return {
    cx: frame.width / 2 + (place.cx - frame.width / 2) * zoom,
    cy: frame.height / 2 + (place.cy - frame.height / 2) * zoom,
    width: place.width * zoom,
    height: place.height * zoom,
  }
}

/** The camera's transform at time t from the project's zoom regions. */
export function cameraOf(doc: VideoProject, t: number): Camera {
  return doc.zooms.length ? cameraTransform(cameraAt(doc.zooms, t), doc.width, doc.height) : NO_CAMERA
}

/**
 * The compositing plan at time t: background, then video tracks from the bottom up. `camera: false` leaves the zoom
 * regions out (the preview shows the whole frame while a region's target is being placed).
 */
export function planFrame(doc: VideoProject, t: number, options: { camera?: boolean } = {}): FramePlan {
  const layers: Layer[] = []
  const videoTracks = doc.tracks.filter((track) => track.kind === "video")
  for (let index = videoTracks.length - 1; index >= 0; index--) {
    const track = videoTracks[index]
    if (track.hidden) continue
    let dim = 0
    for (const active of activeOnTrack(track, t)) {
      dim = Math.max(dim, active.dim)
      const clip = active.clip
      const opacity = active.visibility * clip.transform.opacity * (clip.kind === "text" || clip.kind === "audio" ? 1 : levelsAt(clip.motion, t - clip.start).opacity)
      if (clip.kind === "text") {
        if (opacity <= 0 || !clip.text.trim()) continue
        const size = clip.size * clip.transform.scale
        const at = zoomAbout(doc, { cx: doc.width / 2 + clip.transform.x, cy: doc.height / 2 + clip.transform.y, width: size, height: size }, active.zoom)
        layers.push({
          type: "text", clipId: clip.id, text: clip.text, font: clip.font, bold: clip.bold, size: at.width, color: clip.color,
          box: clip.box, boxOpacity: clip.boxOpacity, cx: at.cx, cy: at.cy, rotation: clip.transform.rotation, opacity,
        })
        continue
      }
      if (clip.kind === "audio" || opacity <= 0) continue
      const asset = doc.assets[clip.assetId]
      if (!asset || asset.width <= 0 || asset.height <= 0) continue
      const source = cropRect(asset.width, asset.height, clip.crop)
      const move = clip.motion.length ? motionAt(clip.motion, t - clip.start) : null
      const transform = move ? { ...clip.transform, x: clip.transform.x + move.x, y: clip.transform.y + move.y, scale: clip.transform.scale * move.scale } : clip.transform
      const place = zoomAbout(doc, placePicture(doc, source, transform), active.zoom)
      layers.push({
        type: "media", clipId: clip.id, assetId: clip.assetId, kind: clip.kind,
        sourceTime: clip.kind === "video" ? clamp(active.sourceTime, 0, Math.max(0, asset.duration - 0.001)) : 0,
        source, ...place, rotation: clip.transform.rotation, opacity,
      })
    }
    if (dim > 0) layers.push({ type: "fill", color: "#000000", opacity: dim })
  }
  return { time: t, width: doc.width, height: doc.height, background: doc.background, wallpaper: doc.wallpaper ?? null, layers, camera: options.camera === false ? NO_CAMERA : cameraOf(doc, t) }
}

/** A sound playing at time t. */
export type Voice = { clipId: string; assetId: string; sourceTime: number; speed: number; gain: number }

/** Every sound at time t: audio clips and the sound of video clips, on tracks that aren't muted. */
export function voicesAt(doc: VideoProject, t: number): Voice[] {
  const voices: Voice[] = []
  for (const track of doc.tracks) {
    if (track.muted) continue
    for (const active of activeOnTrack(track, t)) {
      const clip = active.clip
      if (clip.kind !== "video" && clip.kind !== "audio") continue
      const asset = doc.assets[clip.assetId]
      if (!asset?.hasAudio) continue
      voices.push({ clipId: clip.id, assetId: clip.assetId, sourceTime: active.sourceTime, speed: clip.speed, gain: active.gain })
    }
  }
  return voices
}

/** A clip's sound over the export: when it starts and stops on the timeline, and how loud it is at each moment. */
export type AudioSpan = { clipId: string; assetId: string; from: number; to: number; sourceFrom: number; speed: number; sourceDuration: number; gainAt: (t: number) => number }

export function audioSpans(doc: VideoProject): AudioSpan[] {
  const spans: AudioSpan[] = []
  for (const track of doc.tracks) {
    if (track.muted) continue
    track.clips.forEach((clip, index) => {
      if (clip.kind !== "video" && clip.kind !== "audio") return
      const asset = doc.assets[clip.assetId]
      if (!asset?.hasAudio || clip.volume <= 0) return
      const { from, to } = clipSpan(track, index)
      spans.push({
        clipId: clip.id, assetId: clip.assetId, from, to, speed: clip.speed, sourceDuration: asset.duration,
        sourceFrom: clip.offset + (from - clip.start) * clip.speed,
        gainAt: (t) => activeOnTrack({ ...track, clips: track.clips }, t).find((active) => active.clip.id === clip.id)?.gain ?? 0,
      })
    })
  }
  return spans.sort((a, b) => a.from - b.from)
}

/** Clip ids whose pictures show at some time in [from, to] (for loading sources ahead). */
export function clipsBetween(doc: VideoProject, from: number, to: number) {
  const ids = new Set<string>()
  for (const track of doc.tracks) {
    track.clips.forEach((clip, index) => {
      const span = clipSpan(track, index)
      if (span.from <= to && span.to >= from) ids.add(clip.id)
    })
  }
  return ids
}

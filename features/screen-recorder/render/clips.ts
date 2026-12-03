/**
 * One frame of the whole video: the clip playing at that moment (a take drawn by render/draw.ts with that take's
 * files, or a title card), and during a crossfade the other clip's held frame blended on top. The preview and the
 * export both draw through here, so a multi-take edit looks the same in both.
 */

import type { ScreenProject } from "../model/project.ts"
import { blendAt, clipAt, clipsOf, joins, placeClips, type Join, type Placed } from "../model/takes.ts"
import { sourceToProgram } from "../model/timeline.ts"
import { drawComposition, makeScene, type Context2D, type DrawOptions, type Pictures, type Scene } from "./draw.ts"
import { drawTitleCard } from "./title.ts"

/** What doesn't change from frame to frame: the scene, the clips, where they join, and each take's scene. */
export type Composition = { doc: ScreenProject; scene: Scene; placed: Placed[]; joins: Join[]; scenes: Map<string, Scene> }

export function makeComposition(doc: ScreenProject): Composition {
  const scene = makeScene(doc)
  const placed = placeClips(clipsOf(doc))
  const scenes = new Map<string, Scene>()
  for (const item of placed) {
    if (item.clip.kind !== "take") continue
    // Each take draws with its own files (their sizes place the frame and the camera); everything else is shared.
    scenes.set(item.clip.id, doc.clips?.length ? { ...scene, doc: { ...doc, sources: item.clip.sources } } : scene)
  }
  return { doc, scene, placed, joins: joins(doc, scene.segs), scenes }
}

/** The clips to draw at source time `time`: the one playing, and the one blending in or out (with its held time). */
export function frameClips(composition: Composition, time: number) {
  const program = sourceToProgram(composition.scene.segs, time)
  return { program, main: clipAt(composition.placed, time), blend: blendAt(composition.joins, program) }
}

export type FrameOptions = DrawOptions & {
  /** A second canvas the size of the frame, for crossfades. */
  blendLayer?: () => OffscreenCanvas | HTMLCanvasElement | null
}

function drawClip(context: Context2D, composition: Composition, placed: Placed | null, pictures: Pictures, time: number, options: DrawOptions) {
  if (placed?.clip.kind === "title") {
    drawTitleCard(context, composition.doc, pictures, placed.clip.card, Math.max(0, time - placed.start), placed.end - placed.start, options.width, options.height)
    return
  }
  const scene = (placed && composition.scenes.get(placed.clip.id)) ?? composition.scene
  drawComposition(context, scene, pictures, { ...options, time })
}

/** Draws the frame at source time `time`. `pictures(clipId)` gives a clip's current screen and camera frames. */
export function drawFrame(context: Context2D, composition: Composition, pictures: (clipId: string | null) => Pictures, options: FrameOptions) {
  const { main, blend } = frameClips(composition, options.time)
  drawClip(context, composition, main, pictures(main?.clip.id ?? null), options.time, options)
  if (!blend || blend.weight <= 0.001) return
  const layer = options.blendLayer?.()
  const layerContext = layer?.getContext("2d") as Context2D | null | undefined
  if (!layer || !layerContext) return
  drawClip(layerContext, composition, blend.clip, pictures(blend.clip.clip.id), blend.time, { ...options, time: blend.time })
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = Math.min(1, blend.weight)
  context.drawImage(layer, 0, 0, options.width, options.height)
  context.globalAlpha = 1
}

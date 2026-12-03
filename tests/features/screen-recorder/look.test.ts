import assert from "node:assert/strict"
import { test } from "node:test"

import { makeProjection } from "../../../lib/graphics/perspective.ts"
import { driftPoint, FIXED_ANGLES, orbitTilt, tiltAt, tiltEnvelope, zoomWeight } from "../../../features/screen-recorder/model/camera3d.ts"
import { insetSource } from "../../../features/screen-recorder/model/layout.ts"
import {
  cropFromPixels, cropToPixels, DEFAULT_LOOK, dragCrop, FULL_CROP, isFullCrop, MIN_CROP, normalizeCrop, parseLook, sourceRect, type Look,
} from "../../../features/screen-recorder/model/look.ts"
import { applyLookPreset, LOOK_PRESETS, matchesPreset, withLook, withLookPreset } from "../../../features/screen-recorder/model/look-presets.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject, withTake, type ScreenProject } from "../../../features/screen-recorder/model/project.ts"
import { segments } from "../../../features/screen-recorder/model/timeline.ts"
import { programZooms } from "../../../features/screen-recorder/model/zoom.ts"
import { applyChromaKey, keyAlpha } from "../../../features/screen-recorder/render/chroma.ts"
import { PERSPECTIVE, screenLayout } from "../../../features/screen-recorder/render/frame.ts"
import { screenRect } from "../../../features/screen-recorder/render/draw.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)

function recorded(): ScreenProject {
  return withTake(createProject(), { screen: { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1, duration: 20, width: 1920, height: 1080, hasAudio: false, offset: 0 }, camera: null, mic: null })
}
const withLookOf = (doc: ScreenProject, patch: Partial<Look>): ScreenProject => ({ ...doc, style: withLook(doc.style, patch) })

/* ----------------------------------------------------------------- presets */

test("there are eight Looks with unique ids and names, each a different combination", () => {
  assert.equal(LOOK_PRESETS.length, 8)
  assert.equal(new Set(LOOK_PRESETS.map((preset) => preset.id)).size, 8)
  assert.equal(new Set(LOOK_PRESETS.map((preset) => preset.name)).size, 8)
  const doc = recorded()
  const styles = LOOK_PRESETS.map((preset) => JSON.stringify(applyLookPreset(doc.style, preset)))
  assert.equal(new Set(styles).size, 8)
  // Between them they use every frame and every 3D camera.
  assert.deepEqual(new Set(LOOK_PRESETS.map((preset) => preset.frame)), new Set(["none", "browser-light", "browser-dark", "laptop", "monitor"]))
  assert.deepEqual(new Set(LOOK_PRESETS.map((preset) => preset.camera3d.preset)), new Set(["off", "left", "right", "orbit"]))
})

test("a Look restyles everything at once but keeps what belongs to the recording", () => {
  const base = recorded()
  const doc: ScreenProject = {
    ...base,
    style: {
      ...withLook(base.style, { crop: { x: 0.1, y: 0.05, width: 0.8, height: 0.9 }, address: "acme.dev", chroma: { ...DEFAULT_LOOK.chroma, enabled: true } }),
      aspect: "1:1", resolution: 1440, inset: 2, camera: { ...base.style.camera, position: "top-left", size: 30, mirror: false },
    },
  }
  const keynote = LOOK_PRESETS.find((preset) => preset.id === "keynote")!
  const next = withLookPreset(doc, keynote)
  assert.deepEqual(next.style.background, keynote.background)
  assert.equal(next.style.padding, keynote.padding)
  assert.equal(next.style.shadow, keynote.shadow)
  assert.equal(next.style.look?.frame, "laptop")
  assert.deepEqual(next.style.look?.camera3d, keynote.camera3d)
  assert.equal(next.style.camera.shape, keynote.camera.shape)
  // Kept:
  assert.equal(next.style.aspect, "1:1")
  assert.equal(next.style.resolution, 1440)
  assert.equal(next.style.inset, 2)
  assert.deepEqual(next.style.look?.crop, { x: 0.1, y: 0.05, width: 0.8, height: 0.9 })
  assert.equal(next.style.look?.address, "acme.dev")
  assert.equal(next.style.look?.chroma.enabled, true)
  assert.equal(next.style.camera.position, "top-left")
  assert.equal(next.style.camera.size, 30)
  assert.equal(next.style.camera.mirror, false)
  assert.ok(matchesPreset(next.style, keynote))
  assert.ok(!matchesPreset(next.style, LOOK_PRESETS[0]))
  assert.ok(!matchesPreset({ ...next.style, padding: 3 }, keynote))
})

test("a Look's image background replaces an uploaded one, which is then dropped from the project", () => {
  const base = recorded()
  const doc: ScreenProject = { ...base, images: { img: { id: "img", name: "bg.png", type: "image/png", size: 1, width: 10, height: 10 } }, style: { ...base.style, background: { kind: "image", assetId: "img" } } }
  assert.deepEqual(withLookPreset(doc, LOOK_PRESETS[1]).images, {})
})

test("looks round-trip through the project file, and projects without one still open", () => {
  const doc = withLookOf(recorded(), { frame: "browser-dark", address: "hello.dev", camera3d: { preset: "orbit", scope: "zooms", strength: 60 }, crop: { x: 0, y: 0.04, width: 1, height: 0.92 } })
  assert.deepEqual(parseProject(serializeProject(doc)).style.look, doc.style.look)
  const old = recorded()
  assert.equal(old.style.look, undefined)
  assert.equal(parseProject(serializeProject(old)).style.look, undefined)
  assert.equal(parseLook(undefined), undefined)
  assert.throws(() => parseProject(serializeProject(withLookOf(recorded(), { frame: "phone" as never }))), /frame/)
  assert.throws(() => parseProject(serializeProject(withLookOf(recorded(), { chroma: { ...DEFAULT_LOOK.chroma, color: "green" } }))), /key/)
})

/* -------------------------------------------------------------------- crop */

test("crop handles stop at the edges and at the minimum size; moving keeps the size", () => {
  const start = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }
  assert.deepEqual(dragCrop(start, "nw", -0.5, -0.5), { x: 0, y: 0, width: 0.6, height: 0.6 })
  assert.deepEqual(dragCrop(start, "e", 0.9, 0), { x: 0.1, y: 0.1, width: 0.9, height: 0.5 })
  const squeezed = dragCrop(start, "w", 0.9, 0)
  close(squeezed.width, MIN_CROP, 1e-9, "min width")
  close(squeezed.x + squeezed.width, 0.6, 1e-9, "right edge stays")
  assert.deepEqual(dragCrop(start, "move", 0.8, -0.3), { x: 0.5, y: 0, width: 0.5, height: 0.5 })
  assert.deepEqual(dragCrop(start, "s", 0, 0.1), { x: 0.1, y: 0.1, width: 0.5, height: 0.6 })
  assert.deepEqual(normalizeCrop({ x: 0.9, y: -1, width: 0.5, height: 2 }), { x: 0.5, y: 0, width: 0.5, height: 1 })
  assert.ok(isFullCrop(FULL_CROP) && !isFullCrop(start))
})

test("crop pixel fields round-trip, and an uncropped recording shows exactly what the inset did before", () => {
  const crop = cropFromPixels({ x: 0, y: 84, width: 1920, height: 996 }, 1920, 1080)
  assert.deepEqual(cropToPixels(crop, 1920, 1080), { x: 0, y: 84, width: 1920, height: 996 })
  assert.deepEqual(sourceRect(FULL_CROP, 3, 1920, 1080), insetSource({ inset: 3 }, 1920, 1080))
  // The inset trims the crop, not the whole recording.
  const shown = sourceRect({ x: 0.5, y: 0, width: 0.5, height: 1 }, 10, 1000, 1000)
  close(shown.x, 550); close(shown.width, 400); close(shown.y, 100); close(shown.height, 800)
  // A crop changes the recording's box to its own shape.
  const cropped = withLookOf(recorded(), { crop: { x: 0, y: 0, width: 0.5, height: 1 } })
  const box = screenRect(cropped, 1920, 1080)
  close(box.width / box.height, (1920 * 0.5) / 1080, 1e-6, "cropped aspect")
})

/* ------------------------------------------------------- 3D camera and frame */

test("the orbit turns the near side toward the eye: focus right brings the right edge closer", () => {
  const size = { width: 1600, height: 900 }
  const right = makeProjection(size, orbitTilt(1, 0.5), PERSPECTIVE)
  const edge = (project: typeof right, x: number) => Math.abs(project({ x, y: 450 }).y - project({ x, y: -450 }).y)
  assert.ok(edge(right, 800) > edge(right, -800), "right edge taller (closer) when the eye is to the right")
  const left = makeProjection(size, orbitTilt(0, 0.5), PERSPECTIVE)
  assert.ok(edge(left, -800) > edge(left, 800))
  // Eye above (focus at the top): the top edge is the wider, nearer one.
  const top = makeProjection(size, orbitTilt(0.5, 0), PERSPECTIVE)
  const width = (y: number) => Math.abs(top({ x: 800, y }).x - top({ x: -800, y }).x)
  assert.ok(width(-450) > width(450))
  // OpenScreen's numbers: ±22° azimuth at the edges, 4° resting elevation, ±12° more at the top and bottom.
  assert.deepEqual(orbitTilt(1, 0.5), { x: -4, y: -22, z: 0 })
  assert.deepEqual(orbitTilt(0.5, 0), { x: -16, y: -0, z: 0 })
  assert.equal(FIXED_ANGLES.left.y, -FIXED_ANGLES.right.y)
})

test("the 3D camera is flat when off, follows the zoom's weight in zooms-only mode, and drifts over the whole video", () => {
  const off = DEFAULT_LOOK
  assert.deepEqual(tiltAt(off, 3, { x: 0.9, y: 0.1 }, 1), { x: 0, y: 0, z: 0 })
  const zooms: Look = { ...DEFAULT_LOOK, camera3d: { preset: "right", scope: "zooms", strength: 100 } }
  assert.deepEqual(tiltAt(zooms, 3, { x: 0.5, y: 0.5 }, 0), { x: 0, y: 0, z: 0 })
  assert.deepEqual(tiltAt(zooms, 3, { x: 0.5, y: 0.5 }, 1), FIXED_ANGLES.right)
  close(tiltAt(zooms, 3, { x: 0.5, y: 0.5 }, 0.5).y, FIXED_ANGLES.right.y / 2)
  const half: Look = { ...DEFAULT_LOOK, camera3d: { preset: "left", scope: "video", strength: 50 } }
  close(tiltAt(half, 0, { x: 0.5, y: 0.5 }, 0).y, FIXED_ANGLES.left.y / 2)
  const orbit: Look = { ...DEFAULT_LOOK, camera3d: { preset: "orbit", scope: "video", strength: 100 } }
  const a = tiltAt(orbit, 0, { x: 0.5, y: 0.5 }, 0)
  const b = tiltAt(orbit, 3.5, { x: 0.5, y: 0.5 }, 0)
  assert.notDeepEqual(a, b)
  // The drift stays inside the orbit, so inside the layout's envelope.
  for (let t = 0; t < 60; t += 0.37) {
    const point = driftPoint(t)
    assert.ok(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)
  }
  assert.equal(tiltEnvelope(orbit).length, 9)
  assert.deepEqual(tiltEnvelope(off), [{ x: 0, y: 0, z: 0 }])
})

test("the zoom weight eases in over the ramp, holds inside and between chained zooms", () => {
  const doc: ScreenProject = {
    ...recorded(),
    zooms: [
      { id: "a", start: 2, end: 4, scale: 2, x: 0.3, y: 0.3, easing: "linear", ramp: 1 },
      { id: "b", start: 5, end: 6, scale: 2, x: 0.7, y: 0.7, easing: "linear", ramp: 1 },
    ],
  }
  const zooms = programZooms(doc, segments(doc))
  assert.equal(zoomWeight(zooms, 0.5), 0)
  close(zoomWeight(zooms, 1.5), 0.5)
  assert.equal(zoomWeight(zooms, 3), 1)
  assert.equal(zoomWeight(zooms, 4.5), 1, "chained")
  close(zoomWeight(zooms, 6.5), 0.5)
  assert.equal(zoomWeight(zooms, 8), 0)
})

test("a tilted or framed screen fits inside the padding at every angle the look can take", () => {
  for (const frame of ["none", "browser-light", "laptop", "monitor"] as const) {
    for (const preset of ["off", "left", "right", "orbit"] as const) {
      const doc = withLookOf({ ...recorded(), style: { ...recorded().style, padding: 8 } }, { frame, camera3d: { preset, scope: "video", strength: 100 } })
      const [W, H] = [1920, 1080]
      const pad = 0.08 * H
      const layout = screenLayout(doc, W, H, 1)
      const size = layout.geometry.size
      for (const tilt of tiltEnvelope(doc.style.look!)) {
        const project = makeProjection(size, tilt, PERSPECTIVE)
        for (const corner of [{ x: 0, y: 0 }, { x: size.width, y: 0 }, { x: size.width, y: size.height }, { x: 0, y: size.height }]) {
          const p = project({ x: corner.x - size.width / 2, y: corner.y - size.height / 2 })
          const x = W / 2 + layout.k * (p.x - layout.shift.x)
          const y = H / 2 + layout.k * (p.y - layout.shift.y)
          assert.ok(x >= pad - 0.01 && x <= W - pad + 0.01 && y >= pad - 0.01 && y <= H - pad + 0.01, `${frame}/${preset}: (${x.toFixed(1)}, ${y.toFixed(1)}) outside`)
        }
      }
      // The recording keeps its shape inside the frame.
      close(layout.screen.width / layout.screen.height, 1920 / 1080, 1e-6, `${frame} screen aspect`)
    }
  }
})

test("a browser frame puts the recording under its bar, and zooms aim at the recording, not the frame", () => {
  const doc = withLookOf(recorded(), { frame: "browser-light" })
  const layout = screenLayout(doc, 1920, 1080, 0)
  assert.ok(layout.geometry.toolbar)
  assert.ok(layout.screen.y > (1080 - layout.geometry.size.height * layout.k) / 2 + 1, "screen sits below the bar")
  assert.deepEqual(screenRect(doc, 1920, 1080), layout.screen)
})

/* ------------------------------------------------------------- chroma key */

test("the chroma key removes the key colour, keeps skin and fades in between", () => {
  const green: [number, number, number] = [0, 177, 64]
  assert.equal(keyAlpha(0, 177, 64, green, 30, 20), 0)
  assert.equal(keyAlpha(20, 150, 60, green, 30, 20), 0, "a darker green from a shadow on the screen")
  assert.equal(keyAlpha(224, 172, 140, green, 30, 20), 1, "skin")
  assert.equal(keyAlpha(30, 30, 30, green, 30, 20), 1, "dark hair")
  const values = Array.from({ length: 41 }, (_, step) => step / 40).map((t) => keyAlpha(Math.round(224 * t), Math.round(177 + (172 - 177) * t), Math.round(64 + (140 - 64) * t), green, 30, 20))
  for (let index = 1; index < values.length; index++) assert.ok(values[index] >= values[index - 1], "alpha grows away from the key")
  assert.ok(values.some((value) => value > 0 && value < 1), "a soft edge")
  // Zero softness: a hard edge.
  assert.ok([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((t) => keyAlpha(Math.round(224 * t), 177, 64, green, 30, 0)).every((value) => value === 0 || value === 1 || value > 0.99 || value < 0.01))
  const pixels = new Uint8ClampedArray([0, 177, 64, 255, 224, 172, 140, 255])
  applyChromaKey(pixels, { color: "#00b140", tolerance: 30, softness: 20 })
  assert.equal(pixels[3], 0)
  assert.deepEqual([...pixels.slice(4)], [224, 172, 140, 255])
})

import assert from "node:assert/strict"
import { test } from "node:test"

import { codeLayout, codeLines, CODE_THEMES, LANGUAGES } from "../../../features/design-editor/model/code.ts"
import {
  addLayer, addShot, arrowControl, centreLayer, createDesign, cropFromInsets, duplicateLayer, insetsFromCrop, isEmptyDesign, makeArrow, makeHighlight, makeImage, makeRedact,
  makeShape, makeText, MAX_SHOTS, moveLayer, removeLayer, removeShot, reorderLayer, resizeCanvas, shotSize, updateLayer, usedAssets,
  type ArrowLayer, type DesignDocument,
} from "../../../features/design-editor/model/document.ts"
import { heroBounds, hitsLayer, layoutRow, layoutStack, placeHero, resizeBox, snapToCanvas, tiltsFor } from "../../../features/design-editor/model/layout.ts"
import { clipLength, MOTION_PRESETS, poseAt } from "../../../features/design-editor/model/motion.ts"
import { CANVAS_PRESETS, presetById } from "../../../features/design-editor/model/presets.ts"
import { assetPath, fileStem, parseDocument, parseProject, PROJECT_FORMAT, ProjectError, serializeProject } from "../../../features/design-editor/model/project.ts"
import { applyTemplate, TEMPLATES } from "../../../features/design-editor/model/templates.ts"
import { canvasFont, fontWeight, textHeight, wrapText } from "../../../features/design-editor/model/text.ts"

const info = { name: "shot.png", type: "image/png", width: 2400, height: 1500 }
const withShot = (): DesignDocument => addShot(createDesign(), "asset-1", info)
const near = (actual: number, expected: number, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected}`)

test("a new design is an X post with a wallpaper, a browser frame and nothing on it", () => {
  const doc = createDesign()
  assert.equal(doc.width, 1600)
  assert.equal(doc.height, 900)
  assert.equal(doc.background.kind, "wallpaper")
  assert.equal(doc.look.frame, "browser-light")
  assert.ok(isEmptyDesign(doc))
  assert.ok(!isEmptyDesign(withShot()))
})

test("canvas presets have exact store and social sizes, unique ids", () => {
  assert.equal(new Set(CANVAS_PRESETS.map((preset) => preset.id)).size, CANVAS_PRESETS.length)
  assert.deepEqual(presetById("chrome-screenshot"), { id: "chrome-screenshot", label: "Chrome Web Store screenshot", group: "Stores", width: 1280, height: 800, short: "Chrome screenshot" })
  assert.equal(presetById("app-store-69")?.height, 2868)
  assert.equal(presetById("og-image")?.width, 1200)
  for (const preset of CANVAS_PRESETS) assert.ok(Number.isInteger(preset.width) && Number.isInteger(preset.height), preset.id)
})

test("screenshots: up to three, the newest replaces the last, removing one forgets its picture", () => {
  let doc = createDesign()
  for (let index = 0; index < 4; index++) doc = addShot(doc, `asset-${index}`, info)
  assert.equal(doc.shots.length, MAX_SHOTS)
  assert.deepEqual(doc.shots.map((shot) => shot.assetId), ["asset-0", "asset-1", "asset-3"])
  assert.ok(!("asset-2" in doc.assets))
  doc = removeShot(doc, doc.shots[0].id)
  assert.deepEqual(Object.keys(doc.assets).sort(), ["asset-1", "asset-3"])
})

test("crops convert to and from insets and stay inside the picture", () => {
  const crop = cropFromInsets(info, { top: 10, right: 0, bottom: 20, left: 25 })
  assert.deepEqual(crop, { x: 600, y: 150, width: 1800, height: 1050 })
  assert.deepEqual(insetsFromCrop(info, crop), { top: 10, right: 0, bottom: 20, left: 25 })
  assert.equal(cropFromInsets(info, { top: 0, right: 0, bottom: 0, left: 0 }), null)
  const doc = withShot()
  assert.deepEqual(shotSize(doc, doc.shots[0]), { width: 2400, height: 1500 })
  assert.deepEqual(shotSize(doc, { ...doc.shots[0], crop: crop! }), { width: 1800, height: 1050 })
})

test("layers: add, update, move, duplicate, z-order, centre and delete", () => {
  let doc = createDesign()
  const text = makeText(doc, "Hello")
  const shape = makeShape(doc, "rect")
  const highlight = makeHighlight(doc)
  doc = addLayer(addLayer(addLayer(doc, text), shape), highlight)
  assert.deepEqual(doc.layers.map((layer) => layer.type), ["text", "shape", "highlight"])
  doc = reorderLayer(doc, text.id, "front")
  assert.deepEqual(doc.layers.map((layer) => layer.type), ["shape", "highlight", "text"])
  doc = reorderLayer(doc, text.id, "backward")
  assert.deepEqual(doc.layers.map((layer) => layer.type), ["shape", "text", "highlight"])
  doc = reorderLayer(doc, text.id, "back")
  assert.equal(doc.layers[0].id, text.id)
  assert.equal(reorderLayer(doc, text.id, "back"), doc, "no change keeps the same document")
  doc = updateLayer(doc, text.id, { x: 10, y: 20 })
  doc = centreLayer(doc, text.id, "x")
  const centred = doc.layers.find((layer) => layer.id === text.id)!
  near(centred.x + centred.width / 2, doc.width / 2, 1)
  assert.equal(centred.y, 20)
  const copy = duplicateLayer(doc, shape.id)
  assert.equal(copy.doc.layers.length, 4)
  assert.equal(copy.doc.layers.findIndex((layer) => layer.id === copy.id), copy.doc.layers.findIndex((layer) => layer.id === shape.id) + 1)
  doc = removeLayer(copy.doc, copy.id!)
  assert.equal(doc.layers.length, 3)
})

test("arrows keep their box around both ends and move as a whole", () => {
  const doc = createDesign()
  const arrow = makeArrow(doc)
  assert.ok(arrow.x < Math.min(arrow.from.x, arrow.to.x) && arrow.y < Math.min(arrow.from.y, arrow.to.y))
  assert.ok(arrow.x + arrow.width > Math.max(arrow.from.x, arrow.to.x))
  const moved = moveLayer(arrow, 10, -5) as ArrowLayer
  assert.deepEqual(moved.from, { x: arrow.from.x + 10, y: arrow.from.y - 5 })
  near(moved.x, arrow.x + 10)
  const straight = { ...arrow, bend: 0 }
  assert.deepEqual(arrowControl(straight), { x: (arrow.from.x + arrow.to.x) / 2, y: (arrow.from.y + arrow.to.y) / 2 })
  const mid = { x: (arrow.from.x + arrow.to.x) / 2, y: (arrow.from.y + arrow.to.y) / 2 }
  assert.ok(hitsLayer(straight, mid, 0, arrowControl(straight)))
  assert.ok(!hitsLayer(straight, { x: 0, y: 0 }, 0, arrowControl(straight)))
})

test("resizing the canvas keeps layers in place relative to it and scales text", () => {
  let doc = createDesign()
  const text = makeText(doc, "Hi")
  doc = addLayer(doc, text)
  const story = resizeCanvas(doc, 1080, 1920, "story")
  assert.equal(story.preset, "story")
  const scaled = story.layers[0]
  assert.equal(scaled.type, "text")
  const factor = Math.min(1080 / 1600, 1920 / 900)
  near((scaled as typeof text).size, Math.round(text.size * factor), 1)
  near(scaled.x + scaled.width / 2, 540, 2)
  assert.equal(resizeCanvas(story, 1080, 1920, "story"), story)
})

test("used assets cover screenshots, image layers and an image background", () => {
  let doc = withShot()
  const image = makeImage(doc, "logo", { width: 200, height: 100 })
  doc = { ...addLayer(doc, image), assets: { ...doc.assets, logo: { name: "logo.png", type: "image/png", width: 200, height: 100 }, bg: { name: "bg.jpg", type: "image/jpeg", width: 10, height: 10 } }, background: { kind: "image", assetId: "bg", blur: 2 } }
  assert.deepEqual(usedAssets(doc).sort(), ["asset-1", "bg", "logo"])
  assert.ok(image.width <= doc.width * 0.4 && image.height <= doc.height * 0.4)
})

test("the hero fits inside the padding, scales about the centre and follows the nudge", () => {
  const doc = withShot()
  const canvas = { width: doc.width, height: doc.height }
  const [item] = placeHero(doc.look, [{ width: 2400, height: 1500 }], canvas)
  const pad = 900 * 0.1
  assert.ok(item.rect.x >= pad - 1e-6 && item.rect.y >= pad - 1e-6)
  assert.ok(item.rect.x + item.rect.width <= 1600 - pad + 1e-6 && item.rect.y + item.rect.height <= 900 - pad + 1e-6)
  near(item.rect.x + item.rect.width / 2, 800)
  const [half] = placeHero({ ...doc.look, scale: 50, offsetX: 10 }, [{ width: 2400, height: 1500 }], canvas)
  near(half.rect.width, item.rect.width / 2)
  near(half.rect.x + half.rect.width / 2, 800 + 160)
  const bounds = heroBounds([item])!
  near(bounds.x, item.rect.x); near(bounds.width, item.rect.width, 1e-6)
  assert.equal(heroBounds([]), null)
})

test("row, fan and stack layouts place several screenshots without overlap (row) or as a cascade (stack)", () => {
  const rects = layoutRow({ width: 1600, height: 900 }, 10, 4, [{ width: 1, height: 2 }, { width: 1, height: 2 }, { width: 1, height: 2 }])
  assert.equal(rects.length, 3)
  for (let index = 1; index < 3; index++) assert.ok(rects[index].x >= rects[index - 1].x + rects[index - 1].width)
  const tilts = tiltsFor(3, { x: 5, y: 0, z: 0 }, "fan")
  assert.ok(tilts[0].y > 0 && tilts[1].y === 0 && tilts[2].y < 0)
  const stack = layoutStack({ width: 1600, height: 900 }, 10, [{ width: 16, height: 10 }, { width: 16, height: 10 }])
  assert.ok(stack[1].x > stack[0].x && stack[1].y > stack[0].y)
  assert.ok(stack[1].x + stack[1].width <= 1600 - 90 + 1e-6)
})

test("resize handles keep the opposite corner; Shift keeps the shape; snapping finds the centre", () => {
  const box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 }
  assert.deepEqual(resizeBox(box, "se", { x: 400, y: 260 }, false), { x: 100, y: 100, width: 300, height: 160 })
  const kept = resizeBox(box, "se", { x: 400, y: 260 }, true)
  near(kept.width / kept.height, 2)
  assert.deepEqual(resizeBox(box, "w", { x: 50, y: 0 }, false), { x: 50, y: 100, width: 250, height: 100 })
  const snapped = snapToCanvas({ x: 695, y: 10, width: 200, height: 50 }, { width: 1600, height: 900 }, 8)
  assert.equal(snapped.dx, 5)
  assert.equal(snapped.guides.x, 800)
})

test("motion: reveals start hidden and settle; loops repeat; unknown is at rest", () => {
  const start = poseAt("hero-landing", 0)
  assert.equal(start.opacity, 0)
  near(start.tilt.x, 25)
  const end = poseAt("hero-landing", 5)
  assert.equal(end.opacity, 1)
  near(end.tilt.x, 0)
  near(end.scale, 1)
  near(poseAt("orbit", 0).tilt.y, poseAt("orbit", 2.5).tilt.y)
  near(poseAt("orbit", 1.25).tilt.y, -25)
  assert.deepEqual(poseAt("none", 1), { opacity: 1, dx: 0, dy: 0, scale: 1, tilt: { x: 0, y: 0, z: 0 } })
  assert.equal(clipLength("orbit", 3), 2.5)
  assert.equal(clipLength("hero-landing", 1), 1.7)
  assert.equal(clipLength("none", 20), 10)
  assert.equal(new Set(MOTION_PRESETS.map((preset) => preset.id)).size, MOTION_PRESETS.length)
})

test("text wraps by words and breaks long words; height follows the lines and the fill", () => {
  const measure = (text: string) => text.length * 10
  assert.deepEqual(wrapText("hello big world", 100, measure), ["hello big", "world"])
  assert.deepEqual(wrapText("abcdefghijkl", 50, measure), ["abcde", "fghij", "kl"])
  assert.deepEqual(wrapText("a\n\nb", 100, measure), ["a", "", "b"])
  const layer = { text: "hello big world", width: 100, size: 20, lineHeight: 1.5, fill: null }
  assert.equal(textHeight(layer, measure), 60)
  assert.ok(textHeight({ ...layer, fill: "#000000" }, measure) > 60)
  assert.equal(fontWeight("serif", 700), 400)
  assert.equal(canvasFont({ font: "inter", size: 40, weight: 650 }), "600 40px \"Inter Variable\", system-ui, sans-serif")
})

test("code cards: tabs to spaces, a gutter for line numbers, a bar for the title", () => {
  assert.deepEqual(codeLines("a\n\tb\n\n"), ["a", "  b"])
  const card = { code: "const a = 1\nconst bb = 22", fontSize: 20, lineNumbers: false, chrome: "dots" as const, title: "" }
  const plain = codeLayout(card, 12)
  const numbered = codeLayout({ ...card, lineNumbers: true }, 12)
  assert.ok(numbered.gutter > 0 && plain.gutter === 0)
  assert.ok(plain.bar > 0)
  assert.ok(codeLayout({ ...card, chrome: "none" }, 12).height < plain.height)
  assert.equal(new Set(CODE_THEMES.map((theme) => theme.id)).size, CODE_THEMES.length)
  assert.ok(LANGUAGES.length >= 15)
})

test("templates keep the screenshots and make the right canvas", () => {
  const doc = withShot()
  for (const template of TEMPLATES) {
    const made = applyTemplate(doc, template)
    const preset = presetById(template.preset)!
    assert.equal(made.width, preset.width, template.id)
    assert.equal(made.height, preset.height, template.id)
    assert.equal(made.hero, template.hero, template.id)
    assert.deepEqual(made.shots, doc.shots)
    for (const layer of made.layers) assert.ok(layer.x >= 0 && layer.x + layer.width <= made.width, `${template.id} text inside`)
  }
  assert.ok(TEMPLATES.some((template) => template.hero === "none"), "a text-only template")
  assert.ok(TEMPLATES.some((template) => template.hero === "code"), "a code template")
  assert.ok(TEMPLATES.some((template) => (template.shots ?? 1) > 1), "a multi-screenshot layout")
})

test("project files round-trip and refuse what isn't one", () => {
  let doc = withShot()
  doc = addLayer(doc, makeText(doc, "Hi"))
  doc = addLayer(doc, makeArrow(doc))
  doc = addLayer(doc, makeRedact(doc, "pixelate"))
  const json = serializeProject(doc)
  assert.deepEqual(parseProject(json), doc)
  assert.throws(() => parseProject("{"), ProjectError)
  assert.throws(() => parseProject(JSON.stringify({ format: "other", version: 1, document: doc })), /isn’t a Screenshot Editor project/)
  assert.throws(() => parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: 99, document: doc })), /newer version/)
  assert.equal(assetPath("a-1"), "assets/a-1")
  assert.equal(fileStem("  My: launch / card "), "My-launch-card")
})

test("damaged or hand-edited documents are brought back into range", () => {
  const doc = withShot()
  const raw = JSON.parse(JSON.stringify(doc))
  raw.width = 999_999
  raw.look.padding = -5
  raw.look.frame = "spaceship"
  raw.background = { kind: "wallpaper", id: "nope" }
  raw.shots[0].crop = { x: 9999, y: 0, width: 5000, height: 10 }
  raw.layers = [{ id: "t", type: "text", text: "ok", color: "red" }, { id: "x", type: "unknown" }, { id: "../bad", type: "text" }, { id: "img", type: "image", assetId: "missing" }]
  raw.motion = { preset: "rocket", duration: 99 }
  const parsed = parseDocument(raw)
  assert.equal(parsed.width, 4096)
  assert.equal(parsed.look.padding, 0)
  assert.equal(parsed.look.frame, "browser-light")
  assert.equal(parsed.background.kind, "wallpaper")
  assert.deepEqual(parsed.shots[0].crop, { x: 2399, y: 0, width: 1, height: 10 })
  assert.equal(parsed.layers.length, 1)
  assert.equal(parsed.layers[0].type === "text" && parsed.layers[0].color, "#ffffff")
  assert.deepEqual(parsed.motion, { preset: "none", duration: 10 })
  raw.assets["asset-1"].type = "text/html"
  assert.throws(() => parseDocument(raw), /isn’t an image/)
})

test("the sidebar's template list matches the templates", async () => {
  const { DESIGN_TEMPLATES, readDesignIntent, parseCurrentDesign } = await import("../../../lib/design/catalog.ts")
  assert.deepEqual(DESIGN_TEMPLATES.map(({ id, label, hint }) => ({ id, label, hint })), TEMPLATES.map(({ id, label, hint }) => ({ id, label, hint })))
  assert.deepEqual(readDesignIntent("#template=og"), { kind: "template", id: "og" })
  assert.deepEqual(readDesignIntent("#new"), { kind: "new" })
  assert.equal(readDesignIntent("#template=<x>"), null)
  assert.equal(parseCurrentDesign("{"), null)
  assert.deepEqual(parseCurrentDesign(JSON.stringify({ name: "A", width: 10, height: 20 })), { name: "A", width: 10, height: 20, at: "" })
})

test("a card's edge can be light or dark, and an old or odd project reads as light", () => {
  const dark = { ...createDesign(), look: { ...createDesign().look, edge: 60, edgeTone: "dark" } }
  assert.equal(parseDocument(JSON.parse(JSON.stringify(dark))).look.edgeTone, "dark")
  const before: Partial<typeof dark.look> = { ...dark.look }
  delete before.edgeTone
  assert.equal(parseDocument({ ...dark, look: before }).look.edgeTone, "light")
  assert.equal(parseDocument({ ...dark, look: { ...dark.look, edgeTone: "purple" } }).look.edgeTone, "light")
  assert.equal(createDesign().look.edgeTone, "light")
})

test("a border is a real ring around a card or window, and projects keep its width", async () => {
  const { frameGeometry } = await import("../../../lib/graphics/device-frames.ts")
  const bare = frameGeometry("card", { width: 1000, height: 600 }, 2)
  const ringed = frameGeometry("card", { width: 1000, height: 600 }, 2, 4)
  assert.equal(bare.ring, undefined)
  // 4% of the shorter side (600) is 24px on every side.
  assert.deepEqual(ringed.size, { width: bare.size.width + 48, height: bare.size.height + 48 })
  assert.equal(ringed.body.x, bare.body.x + 24)
  assert.equal(ringed.screen.y, bare.screen.y + 24)
  assert.deepEqual(ringed.silhouette, [ringed.ring])
  assert.equal(ringed.ring!.radius, bare.body.radius + 24)
  // Devices keep their own body; a border only follows the shot.
  assert.equal(frameGeometry("phone", { width: 390, height: 844 }, 2, 4).ring, undefined)

  const doc = withShot()
  const wide = { ...doc, look: { ...doc.look, border: 99, edge: 100 } }
  assert.equal(parseProject(serializeProject(wide)).look.border, 20)
  const old = JSON.parse(serializeProject(doc))
  delete old.document.look.border
  assert.equal(parseProject(JSON.stringify(old)).look.border, 0)
})

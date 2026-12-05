import assert from "node:assert/strict"
import { test } from "node:test"

import { planFrame } from "../../../features/video-editor/model/compose.ts"
import { createProject, updateProject } from "../../../features/video-editor/model/document.ts"
import { parseProject, serializeProject } from "../../../features/video-editor/model/project.ts"
import { drawFrame } from "../../../features/video-editor/render/draw.ts"

test("video editor: a project can sit on a wallpaper, which survives a save and reopen", () => {
  const plain = createProject()
  assert.equal(plain.wallpaper, null)
  const papered = updateProject(plain, { wallpaper: "amethyst" })
  assert.equal(papered.wallpaper, "amethyst")
  assert.equal(planFrame(papered, 0).wallpaper, "amethyst")
  assert.equal(parseProject(serializeProject(papered)).wallpaper, "amethyst")
  // Unknown ids are ignored; null goes back to the colour.
  assert.equal(updateProject(papered, { wallpaper: "no-such" }).wallpaper, "amethyst")
  assert.equal(updateProject(papered, { wallpaper: null }).wallpaper, null)
})

test("video editor: older projects (no wallpaper) and unknown wallpapers open on the colour", () => {
  const saved = JSON.parse(serializeProject(createProject({ background: "#123456" })))
  delete saved.project.wallpaper
  assert.equal(parseProject(JSON.stringify(saved)).wallpaper, null)
  saved.project.wallpaper = "from-a-newer-version"
  const opened = parseProject(JSON.stringify(saved))
  assert.equal(opened.wallpaper, null)
  assert.equal(opened.background, "#123456")
})

test("video editor: the frame is filled with the wallpaper's picture when it's ready, its colour before", () => {
  const calls: unknown[][] = []
  const context = {
    setTransform: () => undefined, translate: () => undefined, rotate: () => undefined,
    set fillStyle(value: unknown) { calls.push(["fillStyle", value]) },
    set globalAlpha(_: number) {}, set globalCompositeOperation(_: string) {}, set imageSmoothingEnabled(_: boolean) {}, set imageSmoothingQuality(_: string) {},
    fillRect: (...args: unknown[]) => calls.push(["fillRect", ...args]),
    drawImage: (...args: unknown[]) => calls.push(["drawImage", ...args.slice(1)]),
  } as unknown as CanvasRenderingContext2D
  const doc = updateProject(createProject({ width: 1600, height: 1000 }), { wallpaper: "amethyst" })
  drawFrame(context, planFrame(doc, 0), () => null, 0.5)
  assert.deepEqual(calls, [["fillStyle", "#812d88"], ["fillRect", 0, 0, 800, 500]])
  calls.length = 0
  drawFrame(context, planFrame(doc, 0), () => null, 0.5, { width: 2560, height: 1600 } as unknown as ImageBitmap)
  assert.deepEqual(calls, [["drawImage", 0, 0, 2560, 1600, 0, 0, 800, 500]])
})

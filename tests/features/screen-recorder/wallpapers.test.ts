import assert from "node:assert/strict"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { CURRENT_WALLPAPERS, DEFAULT_WALLPAPER, drawWallpaper, OLDER_WALLPAPERS, wallpaper, WALLPAPER_COLLECTIONS, WALLPAPERS, wallpaperTitle, wallpaperUrl } from "../../../lib/graphics/wallpapers.ts"
import { DEFAULTS, sanitizeOptions } from "../../../features/device-mockups/model/settings.ts"
import { LOOK_PRESETS } from "../../../features/screen-recorder/model/look-presets.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject } from "../../../features/screen-recorder/model/project.ts"
import { drawBackground, wallpaperKey, type Pictures } from "../../../features/screen-recorder/render/draw.ts"

const PUBLIC = join(import.meta.dirname, "..", "..", "..", "public")
/** Every id saved projects may name from before the current set. */
const OLDER_IDS = ["dusk", "lagoon", "peach", "glacier", "ember", "forest", "aurora", "sand", "slate", "rose", "ocean", "paper"]

/** A WebP file's pixel size, from its VP8, VP8L or VP8X header. */
function webpSize(bytes: Buffer) {
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF")
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP")
  const chunk = bytes.toString("ascii", 12, 16)
  if (chunk === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
  if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) }
  const bits = bytes.readUInt32LE(21)
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) }
}

test("wallpapers: the current ones in three collections, distinct ids and names, light and dark", () => {
  assert.deepEqual(WALLPAPER_COLLECTIONS.map((group) => group.id), ["layers", "places", "fluid"])
  assert.equal(WALLPAPER_COLLECTIONS.reduce((sum, group) => sum + group.papers.length, 0), CURRENT_WALLPAPERS.length)
  assert.equal(WALLPAPER_COLLECTIONS[0].papers.length, 24)
  assert.ok(WALLPAPER_COLLECTIONS.find((group) => group.id === "fluid")!.papers.length >= 8)
  assert.equal(new Set(WALLPAPERS.map((paper) => paper.id)).size, WALLPAPERS.length)
  assert.equal(new Set(WALLPAPERS.map((paper) => paper.name)).size, WALLPAPERS.length)
  for (const group of WALLPAPER_COLLECTIONS) {
    assert.ok(group.papers.some((paper) => paper.tone === "light"), `${group.id} has a light one`)
    assert.ok(group.papers.some((paper) => paper.tone === "dark"), `${group.id} has a dark one`)
  }
  // Drawn artwork isn't named after an OS release; photographs are named after the real place they show, and
  // nothing claims to be Apple's.
  const releases = /sonoma|ventura|monterey|big ?sur|catalina|mojave|sequoia|tahoe|sierra|yosemite|el capitan|mavericks/i
  for (const paper of WALLPAPERS) {
    assert.doesNotMatch(`${paper.id} ${paper.name}`, /apple|mac ?os|os x|macbook/i)
    if (paper.kind === "glow" || paper.collection !== "places") assert.doesNotMatch(`${paper.id} ${paper.name}`, releases)
  }
  assert.equal(wallpaper(DEFAULT_WALLPAPER).kind, "image")
})

test("wallpapers: every photograph credits its photographer and licence", () => {
  for (const paper of CURRENT_WALLPAPERS) {
    if (paper.kind !== "image" || paper.collection !== "places") continue
    assert.match(paper.credit ?? "", /\S.*(public domain|CC0|CC BY)/i, paper.id)
    assert.ok(wallpaperTitle(paper).includes(paper.credit!), paper.id)
  }
})

test("wallpapers: every current one has a 2560×1600 picture (under 250 KB, 480 KB for a photograph) and a 320×200 thumbnail", () => {
  for (const paper of CURRENT_WALLPAPERS) {
    const full = join(PUBLIC, wallpaperUrl(paper)!)
    const thumb = join(PUBLIC, wallpaperUrl(paper, "thumb")!)
    assert.deepEqual(webpSize(readFileSync(full)), { width: 2560, height: 1600 }, paper.id)
    // Drawn ones stay small; photographs get more room (scripts/prepare-place-wallpapers.mjs keeps them under 480 KB).
    const limit = paper.kind === "image" && paper.collection === "places" ? 480 : 250
    assert.ok(statSync(full).size < limit * 1024, `${paper.id} is ${statSync(full).size} bytes`)
    assert.deepEqual(webpSize(readFileSync(thumb)), { width: 320, height: 200 }, `${paper.id} thumbnail`)
    assert.match(paper.base, /^#[0-9a-f]{6}$/)
  }
})

test("wallpapers: every older id still resolves to itself and survives a save and reopen", () => {
  assert.deepEqual(OLDER_WALLPAPERS.map((paper) => paper.id).sort(), [...OLDER_IDS].sort())
  for (const id of OLDER_IDS) {
    assert.equal(wallpaper(id).id, id)
    assert.equal(wallpaperUrl(wallpaper(id)), null)
    const doc = createProject()
    const saved = serializeProject({ ...doc, style: { ...doc.style, background: { kind: "wallpaper", id } } })
    assert.deepEqual(parseProject(saved).style.background, { kind: "wallpaper", id })
  }
  assert.equal(wallpaper("no-such-wallpaper").id, "dusk")
})

test("wallpapers: new projects and the wallpaper Looks use the current set", () => {
  assert.deepEqual(createProject().style.background, { kind: "wallpaper", id: DEFAULT_WALLPAPER })
  const looks = LOOK_PRESETS.filter((look) => look.background.kind === "wallpaper")
  assert.ok(looks.length >= 5)
  for (const look of looks) assert.equal(wallpaper((look.background as { id: string }).id).kind, "image", look.id)
})

type Call = [string, ...unknown[]]
function recorder() {
  const calls: Call[] = []
  const context = {
    set fillStyle(value: unknown) { calls.push(["fillStyle", value]) },
    setTransform: () => undefined,
    fillRect: (...args: unknown[]) => calls.push(["fillRect", ...args]),
    drawImage: (...args: unknown[]) => calls.push(["drawImage", ...args.slice(1)]),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
  }
  return { calls, context: context as unknown as CanvasRenderingContext2D }
}

test("wallpapers: a picture is cropped to fill the frame; before it loads, its average colour fills it", () => {
  const paper = wallpaper("horizon")
  const loaded = recorder()
  drawWallpaper(loaded.context, paper, 1080, 1920, { width: 2560, height: 1600 } as unknown as ImageBitmap)
  assert.deepEqual(loaded.calls, [["drawImage", 830, 0, 900, 1600, 0, 0, 1080, 1920]])
  const waiting = recorder()
  drawWallpaper(waiting.context, paper, 1920, 1080)
  assert.deepEqual(waiting.calls, [["fillStyle", paper.base], ["fillRect", 0, 0, 1920, 1080]])
  const drawn = recorder()
  drawWallpaper(drawn.context, wallpaper("dusk"), 1920, 1080)
  assert.equal(drawn.calls.filter(([name]) => name === "fillRect").length, 4, "the base and three glows")
})

test("wallpapers: the recorder's frame draws the wallpaper's picture from Pictures when it's there", () => {
  const doc = createProject()
  const drawn: number[][] = []
  const pictures: Pictures = { screen: null, camera: null, images: new Map([[wallpaperKey(DEFAULT_WALLPAPER), { width: 2560, height: 1600, draw: (_context, ...rest) => drawn.push(rest) }]]) }
  drawBackground(recorder().context, doc, pictures, 1920, 1080)
  assert.deepEqual(drawn, [[0, 80, 2560, 1440, 0, 0, 1920, 1080]])
})

test("device mockups: a remembered wallpaper is kept when it exists and replaced when it doesn't", () => {
  assert.equal(DEFAULTS.wallpaper, DEFAULT_WALLPAPER)
  assert.equal(DEFAULTS.background, "wallpaper", "a new mockup starts on a wallpaper")
  assert.equal(sanitizeOptions({ background: "wallpaper", wallpaper: "tide" }).wallpaper, "tide")
  assert.equal(sanitizeOptions({ background: "wallpaper", wallpaper: "dusk" }).wallpaper, "dusk")
  assert.equal(sanitizeOptions({ background: "wallpaper", wallpaper: "nope" }).wallpaper, DEFAULT_WALLPAPER)
  assert.equal(sanitizeOptions({ background: "wallpaper" }).background, "wallpaper")
})

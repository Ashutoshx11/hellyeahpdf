import assert from "node:assert/strict"
import { test } from "node:test"

import {
  CAPTION_FONT_SIZE, captionAt, captionCues, cleanCaptionStyle, DEFAULT_CAPTION_STYLE, layoutCaption, paintCaption, wrapCaption, type CaptionContext, type Measure,
} from "../../lib/media/model/captions.ts"
import { chooseEditPath } from "../../lib/media/model/video-edit.ts"
import type { EditJob } from "../../lib/media/model/edit-types.ts"
import type { MediaCapabilities, MediaProbe } from "../../lib/media/model/types.ts"

/** Every character is half the font size wide. */
const measure: Measure = (text, font) => text.length * Number(/(\d+)px/.exec(font)![1]) * 0.5

const cues = [
  { start: 1, end: 2.5, text: "First" },
  { start: 2.5, end: 4, text: "Second" },
  { start: 6, end: 7, text: "   " },
]

test("the cue on screen: start inclusive, end exclusive, blank cues never show", () => {
  assert.equal(captionAt(cues, 0.99), null)
  assert.equal(captionAt(cues, 1)?.text, "First")
  assert.equal(captionAt(cues, 2.4999)?.text, "First")
  assert.equal(captionAt(cues, 2.5)?.text, "Second")
  assert.equal(captionAt(cues, 4), null)
  assert.equal(captionAt(cues, 6.5), null)
  // Overlapping cues: the later start wins.
  assert.equal(captionAt([{ start: 0, end: 5, text: "long" }, { start: 2, end: 3, text: "short" }], 2.5)?.text, "short")
})

test("overlay cues are sorted, trimmed, and empty or backwards ones dropped", () => {
  assert.deepEqual(captionCues([{ start: 3, end: 4, text: " b " }, { start: 1, end: 2, text: "a" }, { start: 5, end: 5, text: "zero" }, { start: 6, end: 7, text: "" }, { start: Number.NaN, end: 1, text: "x" }]), [
    { start: 1, end: 2, text: "a" },
    { start: 3, end: 4, text: "b" },
  ])
})

test("styles are checked: size in range, #rrggbb colour, known position", () => {
  assert.deepEqual(cleanCaptionStyle(undefined), DEFAULT_CAPTION_STYLE)
  assert.deepEqual(cleanCaptionStyle({ fontSize: 1, color: "red", position: "middle" as "top", background: false }), { fontSize: CAPTION_FONT_SIZE.max, color: "#ffffff", background: false, position: "bottom" })
  assert.deepEqual(cleanCaptionStyle({ fontSize: 0, color: "#FFCC00", position: "top" }), { fontSize: CAPTION_FONT_SIZE.min, color: "#ffcc00", background: true, position: "top" })
})

test("wrapping keeps line breaks, fills lines by width and breaks a word wider than the line", () => {
  const font = "600 10px sans"
  // 5 px a character: 60 px fits 12 characters.
  assert.deepEqual(wrapCaption("one two three four", 60, font, measure), ["one two", "three four"])
  assert.deepEqual(wrapCaption("first line\nsecond", 200, font, measure), ["first line", "second"])
  assert.deepEqual(wrapCaption("abcdefghijklmnopqrstuvwxyz", 50, font, measure), ["abcdefghij", "klmnopqrst", "uvwxyz"])
  assert.deepEqual(wrapCaption("  \n ", 50, font, measure), [])
})

test("layout: font from the frame height, centred lines, box above the bottom edge or below the top", () => {
  const frame = { width: 640, height: 360 }
  const style = { ...DEFAULT_CAPTION_STYLE, fontSize: 0.1 }
  const layout = layoutCaption("Hello there", style, frame, measure)!
  assert.equal(layout.fontPx, 36)
  assert.equal(layout.lines.length, 1)
  assert.equal(layout.lines[0].x, 320)
  assert.equal(layout.lines[0].width, 11 * 18)
  const box = layout.box!
  // 6% of 360 from the bottom; line height 45 plus 2 × 8 padding.
  assert.equal(box.y + box.height, 360 - 22)
  assert.equal(box.height, 45 + 2 * 8)
  assert.equal(box.width, 198 + 2 * 16)
  assert.equal(box.x, Math.round((640 - box.width) / 2))
  assert.ok(layout.lines[0].baseline > box.y && layout.lines[0].baseline < box.y + box.height)
  assert.equal(layout.outline, 0)

  const top = layoutCaption("Hello there", { ...style, position: "top" }, frame, measure)!
  assert.equal(top.box!.y, 22)

  // No box: an outline instead.
  const plain = layoutCaption("Hello there", { ...style, background: false }, frame, measure)!
  assert.equal(plain.box, null)
  assert.ok(plain.outline > 0)

  // Too long for one line: wrapped inside 90% of the width minus the padding, every line inside the frame.
  const long = layoutCaption("And so my fellow Americans, ask not what your country can do for you", style, frame, measure)!
  assert.ok(long.lines.length >= 3)
  for (const line of long.lines) assert.ok(line.width <= 640 * 0.9 - 32, line.text)
  assert.ok(long.box!.x >= 0 && long.box!.x + long.box!.width <= 640)
  assert.equal(layoutCaption("   ", style, frame, measure), null)
})

test("painting draws the box and the text of the cue on screen, and nothing between cues", () => {
  const calls: string[] = []
  const context: CaptionContext = {
    font: "", fillStyle: "", strokeStyle: "", lineWidth: 1, lineJoin: "miter", textAlign: "start", textBaseline: "alphabetic",
    measureText(text) { return { width: measure(text, this.font) } },
    fillRect(x, y, width, height) { calls.push(`box ${this.fillStyle} ${x},${y} ${width}x${height}`) },
    fillText(text) { calls.push(`text ${this.fillStyle} ${text}`) },
    strokeText(text) { calls.push(`outline ${text}`) },
    save() {}, restore() {},
  }
  const overlay = { kind: "captions" as const, cues, style: { ...DEFAULT_CAPTION_STYLE, color: "#ffff00" } }
  assert.equal(paintCaption(context, overlay, 5, { width: 640, height: 360 }), false)
  assert.deepEqual(calls, [])
  assert.equal(paintCaption(context, overlay, 1.2, { width: 640, height: 360 }), true)
  assert.equal(calls.length, 2)
  assert.match(calls[0], /^box rgba\(0, 0, 0, 0\.78\) /)
  assert.equal(calls[1], "text #ffff00 First")
  calls.length = 0
  paintCaption(context, { ...overlay, style: { ...overlay.style, background: false } }, 3, { width: 640, height: 360 })
  assert.deepEqual(calls, ["outline Second", "text #ffff00 Second"])
})

const chrome: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["aac", "opus"], aacFallback: true, webassembly: true }
const probe: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 1_000_000, bitrate: 800_000, reader: "webcodecs",
  video: { codec: "avc", width: 640, height: 360, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}

test("burned-in captions only run on WebCodecs, never falling back to ffmpeg, and never as a keyframe cut", () => {
  const job: EditJob = { kind: "edit", container: "mp4", video: { codec: "avc" }, audio: { codec: "aac" }, cut: "exact", overlay: { kind: "captions", cues, style: DEFAULT_CAPTION_STYLE } }
  assert.deepEqual(chooseEditPath(job, [probe], chrome), { path: "webcodecs", reason: "" })
  const noWebCodecs = chooseEditPath(job, [probe], { ...chrome, webcodecs: false })
  assert.equal(noWebCodecs.path, null)
  assert.match(noWebCodecs.reason, /no WebCodecs\. Burning captions in needs WebCodecs/)
  const noEncoder = chooseEditPath(job, [probe], { ...chrome, videoEncode: ["vp9"] })
  assert.equal(noEncoder.path, null)
  assert.match(noEncoder.reason, /can’t encode H\.264.*Burning captions in needs WebCodecs/)
  assert.equal(chooseEditPath({ ...job, cut: "keyframe" }, [probe], chrome).path, null)
  // Without an overlay the same job still falls back.
  assert.equal(chooseEditPath({ ...job, overlay: undefined }, [probe], { ...chrome, webcodecs: false }).path, "ffmpeg")
})

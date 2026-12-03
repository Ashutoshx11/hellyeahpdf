import assert from "node:assert/strict"
import { test } from "node:test"

import { splitSentences, TRANSLATION_MODELS, translationBytes } from "../../../lib/speech/model/translation.ts"
import {
  captionGroups, captionLook, cleanCaptionLook, DEFAULT_CAPTION_LOOK, estimateWords, legacyCaptionStyle, subtitleCues,
} from "../../../features/screen-recorder/model/captions-style.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject, withTake, type ScreenProject } from "../../../features/screen-recorder/model/project.ts"
import { wordsFromPhrases } from "../../../features/screen-recorder/model/transcript.ts"
import { layoutCaptionBlock, pageAt, wrapWords, type Measure } from "../../../features/screen-recorder/render/captions.ts"

const close = (actual: number, expected: number, within = 1e-6) => assert.ok(Math.abs(actual - expected) <= within, `${actual} ≠ ${expected}`)
/** Every character 10 px wide at any size: enough to check wrapping and placement. */
const measure: Measure = (text) => text.length * 10

function project(): ScreenProject {
  const doc = withTake(createProject(), { screen: { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1, duration: 20, width: 1920, height: 1080, hasAudio: true, offset: 0 }, camera: null, mic: null })
  const words = wordsFromPhrases([{ start: 1, end: 3, text: "hello there my friends" }, { start: 5, end: 7, text: "ask not what your country can do" }])
  return { ...doc, transcript: { words, language: "en", model: "Whisper Tiny", source: "screen" } }
}

test("a project without a look gets one from its older caption style, and a look keeps the older style in step", () => {
  const doc = project()
  const look = captionLook({ style: { ...doc.style, captions: { burn: true, style: { fontSize: 0.08, color: "#ff0000", background: false, position: "top" } } } })
  assert.equal(look.position, "top")
  assert.equal(look.fontSize, 0.08)
  assert.equal(look.color, "#ff0000")
  assert.equal(look.backdrop, "outline")
  assert.deepEqual(legacyCaptionStyle({ ...DEFAULT_CAPTION_LOOK, position: "custom", backdrop: "none" }), { fontSize: 0.05, color: "#ffffff", background: false, position: "bottom" })
  // Bad values fall back; good ones are clamped.
  const clean = cleanCaptionLook({ position: "middle" as never, x: 4, maxLines: 9, color: "red", font: "comic" as never, boxOpacity: -1 })
  assert.equal(clean.position, "bottom")
  assert.equal(clean.x, 1)
  assert.equal(clean.maxLines, 3)
  assert.equal(clean.color, "#ffffff")
  assert.equal(clean.font, "sans")
  assert.equal(clean.boxOpacity, 0)
})

test("the look and a translation are saved in the project file; old files still open", () => {
  const doc = project()
  const look = { ...DEFAULT_CAPTION_LOOK, position: "custom" as const, x: 0.3, y: 0.2, highlight: true, maxLines: 1 }
  const translation = { language: "de", model: "OPUS-MT English → German", cues: [{ start: 1, end: 3, text: "Hallo, meine Freunde" }], show: true }
  const saved = { ...doc, style: { ...doc.style, captions: { burn: true, style: legacyCaptionStyle(look), look } }, transcript: { ...doc.transcript!, translation } }
  const back = parseProject(serializeProject(saved))
  assert.deepEqual(back.style.captions.look, look)
  assert.deepEqual(back.transcript?.translation, translation)
  const plain = parseProject(serializeProject(doc))
  assert.equal(plain.style.captions.look, undefined)
  assert.equal(plain.transcript?.translation, undefined)
})

test("caption groups are the kept words of each phrase, or the translated cues when those show", () => {
  const doc = project()
  assert.deepEqual(captionGroups(doc).map((group) => group.words.map((word) => word.text).join(" ")), ["hello there my friends", "ask not what your country can do"])
  // A cut in the middle of a phrase splits it.
  const cut = { ...doc, cuts: [{ id: "c", start: doc.transcript!.words[1].start, end: doc.transcript!.words[1].end }] }
  assert.deepEqual(captionGroups(cut).map((group) => group.words.length), [1, 2, 7])
  const translated = { ...doc, transcript: { ...doc.transcript!, translation: { language: "de", model: "m", cues: [{ start: 1, end: 3, text: "Hallo meine Freunde" }, { start: 5, end: 7, text: "Fragt nicht" }], show: true } } }
  const groups = captionGroups(translated)
  assert.deepEqual(groups.map((group) => group.words.map((word) => word.text).join(" ")), ["Hallo meine Freunde", "Fragt nicht"])
  // Words share the cue's time by length.
  const words = estimateWords({ start: 0, end: 2, text: "ab abcd" })
  close(words[0].end, 2 * (3 / 8))
  close(words[1].end, 2)
})

test("subtitles are timed on the finished video, cuts and speed applied", () => {
  const doc = { ...project(), cuts: [{ id: "c", start: 3.5, end: 4.5 }], speeds: [{ id: "s", start: 5, end: 7, speed: 2 }] }
  const cues = subtitleCues(doc)
  assert.equal(cues[0].text, "hello there my friends")
  close(cues[0].start, 1)
  close(cues[1].start, 4)
  close(cues[1].end, 5)
})

test("captions wrap, show at most so many lines a page, and sit where the look says", () => {
  const doc = project()
  const group = captionGroups(doc)[1]
  const lines = wrapWords(group.words, 120, "f", measure)
  assert.deepEqual(lines.map((line) => line.map((word) => word.text).join(" ")), ["ask not what", "your country", "can do"])
  // One line at a time: each page shows while its words are said.
  assert.equal(pageAt(lines, 1, group.words[0].start)[0][0].text, "ask")
  assert.equal(pageAt(lines, 1, group.words[4].start + 0.01)[0][0].text, "your")
  assert.equal(pageAt(lines, 2, group.words[6].start + 0.01)[0][0].text, "can")

  const look = { ...DEFAULT_CAPTION_LOOK, fontSize: 0.05, maxLines: 3 }
  const bottom = layoutCaptionBlock(group, look, 5.1, 1280, 720, measure)!
  const top = layoutCaptionBlock(group, { ...look, position: "top" }, 5.1, 1280, 720, measure)!
  assert.equal(bottom.lines.length, 1)
  assert.ok(bottom.box.y > 720 / 2)
  assert.equal(top.box.y, Math.round(720 * 0.06))
  const custom = layoutCaptionBlock(group, { ...look, position: "custom", x: 0.25, y: 0.3 }, 5.1, 1280, 720, measure)!
  close(custom.box.x + custom.box.width / 2, 320, 1)
  close(custom.box.y + custom.box.height / 2, 216, 1)
  // Words are laid left to right across the centred line.
  const words = bottom.lines[0].words
  for (let index = 1; index < words.length; index++) assert.ok(words[index].x > words[index - 1].x + words[index - 1].width)
  // An outline only with the outline backdrop.
  assert.equal(bottom.outline, 0)
  assert.ok(layoutCaptionBlock(group, { ...look, backdrop: "outline" }, 5.1, 1280, 720, measure)!.outline > 0)
})

test("translation models are pinned with sizes, and long phrases are split into sentences", () => {
  for (const model of TRANSLATION_MODELS) {
    assert.match(model.revision, /^[0-9a-f]{40}$/)
    assert.ok(translationBytes(model) > 50_000_000)
    assert.match(model.license, /^(CC-BY-4\.0|Apache-2\.0)/)
  }
  assert.deepEqual(splitSentences("Hello there. How are you? Fine"), ["Hello there.", "How are you?", "Fine"])
  assert.deepEqual(splitSentences("no full stop"), ["no full stop"])
})

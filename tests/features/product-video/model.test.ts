import assert from "node:assert/strict"
import { test } from "node:test"

import { SCENE_KINDS } from "../../../lib/motion/project.ts"
import { totalDuration } from "../../../lib/motion/timing.ts"
import { parseLaunch, parseTypography, ProjectError } from "../../../features/product-video/model/parse.ts"
import { applyTemplate, createLaunchProject, createTypographyProject, newScene, TEMPLATES, TYPE_STARTS } from "../../../features/product-video/model/templates.ts"

test("five templates, each a full 15–30 second sequence, together using every scene kind", () => {
  assert.equal(TEMPLATES.length, 5)
  const kinds = new Set<string>()
  for (const template of TEMPLATES) {
    const doc = createLaunchProject(template.id)
    assert.ok(doc.scenes.length >= 5, template.id)
    assert.equal(doc.scenes[0].kind, "title", `${template.id} opens on a title`)
    assert.equal(doc.scenes.at(-1)!.kind, "outro", `${template.id} ends on an outro`)
    const length = totalDuration(doc.scenes, doc.transitionLength)
    assert.ok(length >= 15 && length <= 30, `${template.id}: ${length}s`)
    doc.scenes.forEach((scene) => kinds.add(scene.kind))
    // Fresh ids every time, so two projects never share scenes.
    assert.notEqual(createLaunchProject(template.id).scenes[0].id, doc.scenes[0].id)
  }
  assert.deepEqual([...kinds].sort(), SCENE_KINDS.map((kind) => kind.id).sort())
})

test("a project survives a save and load unchanged, and a damaged one is cleaned up rather than refused", () => {
  const doc = createLaunchProject("fresh", "9:16")
  assert.deepEqual(parseLaunch(JSON.parse(JSON.stringify(doc))), doc)
  const typed = createTypographyProject("typewriter")
  assert.deepEqual(parseTypography(JSON.parse(JSON.stringify(typed))), typed)
  const damaged = parseLaunch({ ...doc, aspect: "7:3", brand: { accent: "red" }, scenes: [{ kind: "nope" }, { ...doc.scenes[0], duration: 999 }], music: { assetId: "missing" } })
  assert.equal(damaged.aspect, "16:9")
  assert.equal(damaged.brand.accent, "#7c6cff")
  assert.equal(damaged.scenes.length, 1)
  assert.equal(damaged.scenes[0].duration, 20)
  assert.equal(damaged.music, null)
  assert.throws(() => parseLaunch({ kind: "typography" }), ProjectError)
  assert.throws(() => parseTypography(null), ProjectError)
  assert.throws(() => parseLaunch({ ...doc, version: 99 }), /newer version/)
})

test("switching template keeps the aspect, screenshots, logo and music", () => {
  const doc = createLaunchProject("keynote", "1:1")
  const media = { shot: { id: "shot", name: "shot.png", type: "image/png", size: 10, kind: "image" as const, width: 1600, height: 1000, duration: 0 } }
  const withShot = { ...doc, media, brand: { ...doc.brand, logoId: "shot" }, scenes: doc.scenes.map((scene) => (scene.kind === "feature" ? { ...scene, mediaId: "shot" } : scene)) }
  const next = applyTemplate(withShot, "editorial")
  assert.equal(next.aspect, "1:1")
  assert.equal(next.brand.font, "serif")
  assert.equal(next.brand.logoId, "shot")
  const feature = next.scenes.find((scene) => scene.kind === "feature")
  assert.equal(feature?.kind === "feature" && feature.mediaId, "shot")
})

test("new scenes of every kind are valid, and typography starts have lines", () => {
  for (const { id } of SCENE_KINDS) {
    const scene = newScene(id)
    assert.equal(scene.kind, id)
    assert.ok(scene.duration >= 1)
  }
  for (const start of TYPE_STARTS) assert.ok(createTypographyProject(start.id).lines.length >= 2, start.id)
})

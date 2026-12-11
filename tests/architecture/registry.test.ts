import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { getWorkspaceRoute, workspaceRoutes } from "../../lib/navigation/workspace-routes.ts"
import { categories, formatsOf, searchTools, studioForPath, studioTools, studios, tools, toolsForFiles } from "../../lib/registry/index.ts"

// Every URL that existed before the registry; search engines and bookmarks point at these.
const LEGACY_PATHS = [
  "/dashboard", "/recent-files", "/starred", "/tools/scan-workflow", "/tools/scan-document", "/tools/ocr-pdf", "/tools/workflow-builder",
  "/tools/page-management", "/tools/merge-pdfs", "/tools/compress-pdf", "/tools/split-pdf", "/tools/alternate-mix", "/tools/pages-per-sheet",
  "/tools/booklet", "/tools/add-blank-pages", "/tools/split-pages-in-half", "/tools/remove-blank-pages", "/tools/flip-mirror", "/tools/organize-pages",
  "/tools/rotate-pdf", "/tools/crop-resize", "/tools/pdf-to-zip", "/tools/delete-pages", "/tools/extract-pages", "/tools/reverse-pages",
  "/tools/duplex-collate", "/tools/combine-one-page", "/tools/fix-page-size", "/tools/rotate-custom", "/tools/overlay-pdf", "/tools/posterize-pdf",
  "/tools/repair-pdf", "/tools/edit-annotate", "/tools/edit-pdf", "/tools/add-watermark", "/tools/page-numbers", "/tools/header-footer",
  "/tools/bates-numbering", "/tools/sign-pdf", "/tools/compare-pdfs", "/tools/grayscale-pdf", "/tools/invert-colors", "/tools/flatten-pdf",
  "/tools/background-color", "/tools/page-labels", "/tools/remove-annotations", "/tools/create-convert-pdf", "/tools/text-to-pdf",
  "/tools/office-to-pdf", "/tools/images-to-pdf", "/tools/convert-other", "/tools/extract-images", "/tools/pdf-to-text", "/tools/pdf-to-word",
  "/tools/pdf-to-images", "/tools/security-privacy", "/tools/protect-pdf", "/tools/edit-metadata", "/tools/unlock-pdf", "/tools/business",
  "/tools/gst-invoice", "/tools/pos-billing", "/tools/gst-filing-prep", "/tools/collaborate-share", "/tools/p2p-share", "/technical-blog",
  "/about", "/sponsor", "/donate",
]

test("every URL from before the registry still has a working page", () => {
  assert.deepEqual(LEGACY_PATHS.filter((path) => !getWorkspaceRoute(path) || getWorkspaceRoute(path)!.planned), [])
})

test("ids and routes are unique, and every reference points at something real", () => {
  const ids = tools.map((tool) => tool.id)
  assert.equal(new Set(ids).size, ids.length, "tool ids")
  assert.equal(new Set(workspaceRoutes.map((route) => route.path)).size, workspaceRoutes.length, "paths")
  assert.equal(new Set(categories.map((category) => category.id)).size, categories.length, "category ids")
  const studioIds = new Set(studios.map((studio) => studio.id))
  for (const tool of tools) {
    assert.ok(studioIds.has(tool.studio), tool.id)
    const category = categories.find((item) => item.id === tool.category)
    assert.ok(category, `${tool.id} category`)
    assert.equal(category.studio, tool.studio, `${tool.id} is in its category's studio`)
    assert.ok(tool.keywords.length && tool.inputs.length && tool.outputs.length && tool.engine.length, tool.id)
  }
})

test("working tools have their own page and planned ones never do", () => {
  for (const tool of tools) {
    if (tool.status === "available") assert.ok(tool.route && getWorkspaceRoute(tool.route)?.kind === "tool", tool.id)
    else assert.equal(tool.route, undefined, tool.id)
  }
})

test("a studio is marked available exactly when it has a working tool", () => {
  for (const studio of studios) assert.equal(studio.status === "available", studioTools(studio.id).length > 0, studio.id)
  assert.deepEqual(studioTools("workflow").map((tool) => tool.id), ["workflow-builder"])
})

test("the Workflow Builder belongs to Workflow Studio, not PDF Studio", () => {
  const builder = tools.find((tool) => tool.id === "workflow-builder")!
  assert.equal(builder.studio, "workflow")
  assert.equal(builder.category, "workflow-build")
  assert.equal(categories.find((category) => category.id === builder.category)?.studio, "workflow")
  assert.equal(builder.route, "/tools/workflow-builder")
  assert.equal(studioForPath("/tools/workflow-builder"), "workflow")
  assert.equal(studioForPath("/workflow"), "workflow")
  assert.equal(getWorkspaceRoute("/tools/workflow-builder")?.studio, "workflow")
  assert.equal(getWorkspaceRoute("/workflow")?.planned, undefined)
  assert.ok(!studioTools("pdf").some((tool) => tool.id === "workflow-builder"), "not listed in PDF Studio")
  assert.equal(searchTools("workflow")[0].id, "workflow-builder")
})

test("the Image Studio tools work, each with its own page, and the studio is open", () => {
  const batchIds = ["compress-image", "convert-image", "resize-image", "crop-image", "rotate-image", "remove-image-metadata"]
  const effectIds = ["watermark-image", "photo-filters"]
  const aiIds = ["remove-background", "upscale-image", "remove-object"]
  const ids = [...batchIds, "image-editor", ...effectIds, ...aiIds]
  const image = studioTools("image").filter((tool) => tool.category === "image-optimize" || tool.category === "image-edit")
  assert.deepEqual(image.map((tool) => tool.id), ids)
  for (const tool of image) {
    assert.equal(tool.route, `/tools/${tool.id}`)
    assert.equal(getWorkspaceRoute(tool.route!)?.studio, "image")
    assert.equal(tool.execution, "local", tool.id)
  }
  for (const tool of image.filter((item) => [...batchIds, ...effectIds].includes(item.id))) assert.ok(tool.batch && tool.requires.includes("web-workers"), tool.id)
  const editor = image.find((tool) => tool.id === "image-editor")!
  assert.equal(editor.category, "image-edit")
  assert.equal(searchTools("layers")[0].id, "image-editor")
  assert.ok(!tools.some((tool) => tool.id === "image-editor" && tool.status === "planned"), "no longer planned")
  // The AI tools run their models on this device too; nothing about them is planned any more.
  for (const tool of image.filter((item) => aiIds.includes(item.id))) {
    assert.deepEqual(tool.engine, ["onnx"], tool.id)
    assert.ok(tool.batch === (tool.id !== "remove-object") && tool.requires.includes("web-workers"), tool.id)
  }
  assert.equal(searchTools("remove bg")[0].id, "remove-background")
  assert.equal(searchTools("upscale")[0].id, "upscale-image")
  assert.equal(searchTools("inpaint")[0].id, "remove-object")
  assert.equal(studios.find((studio) => studio.id === "image")?.status, "available")
  assert.equal(searchTools("exif")[0].id, "remove-image-metadata")
  assert.equal(searchTools("resize")[0].id, "resize-image")
  assert.equal(searchTools("flip image")[0].id, "rotate-image")
  assert.equal(searchTools("watermark")[0].id, "watermark-image")
  assert.equal(searchTools("sepia")[0].id, "photo-filters")
  const forPhotos = toolsForFiles([{ name: "a.png", type: "image/png" }, { name: "b.webp", type: "image/webp" }]).map((tool) => tool.id)
  for (const id of [...batchIds, ...effectIds, "remove-background", "upscale-image"]) assert.ok(forPhotos.includes(id), id)
  assert.equal(getWorkspaceRoute("/image")?.planned, undefined)
})

test("the Image Studio's create tools work, each with its own page, and are no longer planned", () => {
  const ids = ["passport-photo", "collage", "image-to-svg"]
  const create = studioTools("image").filter((tool) => tool.category === "image-create")
  assert.deepEqual(create.map((tool) => tool.id), ids)
  for (const tool of create) {
    assert.equal(tool.route, `/tools/${tool.id}`)
    assert.equal(getWorkspaceRoute(tool.route!)?.kind, "tool")
    assert.equal(getWorkspaceRoute(tool.route!)?.planned, undefined)
    assert.ok(tool.execution === "local" && tool.requires.includes("web-workers"), tool.id)
  }
  assert.equal(tools.filter((tool) => ids.includes(tool.id)).length, 3, "listed once, not also as planned")
  assert.equal(searchTools("passport")[0].id, "passport-photo")
  assert.equal(searchTools("collage")[0].id, "collage")
  assert.equal(searchTools("vectorize")[0].id, "image-to-svg")
  assert.ok(toolsForFiles([{ name: "a.jpg", type: "image/jpeg" }, { name: "b.png", type: "image/png" }]).some((tool) => tool.id === "collage"))
  assert.equal(studioForPath("/tools/image-to-svg"), "image")
})

test("the Video Studio's tools work on the media engine, each with its own page, and the studio is open", () => {
  const convertIds = ["compress-video", "convert-video", "video-to-gif", "extract-audio", "extract-frames", "gif-to-video"]
  const editIds = ["trim-video", "merge-videos", "video-speed", "social-resize-video", "mute-video", "reverse-video", "loop-video"]
  const ids = [...convertIds, ...editIds]
  // Automatic Subtitles is a speech tool and the Video Editor a timeline; each has its own test below.
  const video = studioTools("video").filter((tool) => tool.id !== "auto-subtitles" && tool.id !== "video-editor")
  assert.deepEqual(video.map((tool) => tool.id), ids)
  for (const tool of video) {
    assert.equal(tool.route, `/tools/${tool.id}`)
    assert.equal(getWorkspaceRoute(tool.route!)?.kind, "tool")
    assert.ok(tool.batch && tool.execution === "local" && tool.engine.includes("webcodecs") && tool.engine.includes("ffmpeg"), tool.id)
  }
  assert.equal(tools.filter((tool) => ids.includes(tool.id)).length, ids.length, "listed once, not also as planned")
  for (const id of editIds) assert.equal(tools.find((tool) => tool.id === id)?.category, "video-edit", id)
  assert.equal(studios.find((studio) => studio.id === "video")?.status, "available")
  assert.equal(getWorkspaceRoute("/video")?.planned, undefined)
  assert.equal(searchTools("mov to mp4")[0].id, "convert-video")
  assert.equal(searchTools("gif maker")[0].id, "video-to-gif")
  assert.equal(searchTools("video to mp3")[0].id, "extract-audio")
  assert.equal(searchTools("slow motion")[0].id, "video-speed")
  assert.equal(searchTools("instagram story")[0].id, "social-resize-video")
  assert.equal(searchTools("stitch clips")[0].id, "merge-videos")
  assert.equal(searchTools("silent video")[0].id, "mute-video")
  assert.equal(searchTools("play backwards")[0].id, "reverse-video")
  assert.equal(searchTools("repeat video")[0].id, "loop-video")
  assert.equal(searchTools("gif to mp4")[0].id, "gif-to-video")
  assert.ok(searchTools("crop").some((tool) => tool.id === "trim-video"))
  const forClips = toolsForFiles([{ name: "a.mov", type: "video/quicktime" }, { name: "b.mkv", type: "" }]).map((tool) => tool.id)
  for (const id of ids.filter((id) => id !== "gif-to-video")) assert.ok(forClips.includes(id), id)
  assert.ok(!forClips.includes("gif-to-video"), "GIF to MP4 takes GIFs, not videos")
  assert.ok(toolsForFiles([{ name: "a.gif", type: "image/gif" }]).some((tool) => tool.id === "gif-to-video"))
  assert.equal(studioForPath("/tools/extract-frames"), "video")
  assert.equal(studioForPath("/tools/merge-videos"), "video")
})

test("the speech tools work, each with its own page, and open the Audio and Video studios", () => {
  const ids = ["speech-to-text", "noise-reduction", "auto-subtitles"]
  for (const id of ids) {
    const tool = tools.find((item) => item.id === id)!
    assert.equal(tool.status, "available", id)
    assert.equal(tool.route, `/tools/${id}`)
    assert.equal(getWorkspaceRoute(tool.route!)?.kind, "tool")
    assert.equal(getWorkspaceRoute(tool.route!)?.planned, undefined)
    assert.ok(tool.execution === "local" && tool.requires.includes("web-workers") && tool.requires.includes("webassembly"), id)
  }
  assert.equal(tools.filter((tool) => ids.includes(tool.id)).length, 3, "listed once, not also as planned")
  for (const id of ["speech-to-text", "noise-reduction"]) assert.ok(studioTools("audio").some((tool) => tool.id === id), id)
  assert.ok(studioTools("video").some((tool) => tool.id === "auto-subtitles"))
  for (const id of ["audio", "video"]) assert.equal(studios.find((studio) => studio.id === id)?.status, "available", id)
  assert.equal(getWorkspaceRoute("/audio")?.planned, undefined)
  assert.equal(getWorkspaceRoute("/video")?.planned, undefined)
  assert.equal(studioForPath("/tools/auto-subtitles"), "video")
  assert.equal(studioForPath("/tools/noise-reduction"), "audio")
  assert.equal(searchTools("transcribe")[0].id, "speech-to-text")
  assert.equal(searchTools("denoise")[0].id, "noise-reduction")
  assert.equal(searchTools("captions")[0].id, "auto-subtitles")
  const forRecording = toolsForFiles([{ name: "talk.mp3", type: "audio/mpeg" }]).map((tool) => tool.id)
  assert.ok(forRecording.includes("speech-to-text") && forRecording.includes("noise-reduction"))
  const forVideo = toolsForFiles([{ name: "clip.mp4", type: "video/mp4" }]).map((tool) => tool.id)
  assert.ok(forVideo.includes("auto-subtitles") && forVideo.includes("speech-to-text"))
  // What isn't built stays planned.
})

test("the Audio Studio's first tools work on the media engine, each with its own page, and the studio is open", () => {
  const ids = ["compress-audio", "trim-audio", "remove-silence"]
  const audio = studioTools("audio").filter((tool) => tool.category === "audio-convert")
  assert.deepEqual(audio.map((tool) => tool.id), ids)
  for (const tool of audio) {
    assert.equal(tool.route, `/tools/${tool.id}`)
    assert.equal(getWorkspaceRoute(tool.route!)?.kind, "tool")
    assert.equal(getWorkspaceRoute(tool.route!)?.studio, "audio")
    assert.ok(tool.execution === "local" && tool.engine.includes("webcodecs") && tool.engine.includes("ffmpeg") && tool.requires.includes("web-workers"), tool.id)
  }
  assert.equal(tools.filter((tool) => ids.includes(tool.id)).length, 3, "listed once, not also as planned")
  assert.equal(studios.find((studio) => studio.id === "audio")?.status, "available")
  assert.equal(getWorkspaceRoute("/audio")?.planned, undefined)
  assert.equal(searchTools("convert audio")[0].id, "compress-audio")
  assert.equal(searchTools("flac")[0].id, "compress-audio")
  assert.equal(searchTools("crossfade audio")[0].id, "trim-audio")
  assert.equal(searchTools("dead air")[0].id, "remove-silence")
  const forRecordings = toolsForFiles([{ name: "a.mp3", type: "audio/mpeg" }, { name: "b.flac", type: "" }]).map((tool) => tool.id)
  assert.ok(forRecordings.includes("compress-audio") && forRecordings.includes("trim-audio"))
  assert.ok(!forRecordings.includes("remove-silence"), "one recording at a time")
  assert.ok(toolsForFiles([{ name: "talk.mp4", type: "video/mp4" }]).some((tool) => tool.id === "remove-silence"), "a video's sound")
  assert.equal(studioForPath("/tools/remove-silence"), "audio")
})

test("the Video Editor is a working timeline tool with its own page, in the Video Studio's Timeline Editor category", () => {
  const editor = tools.filter((tool) => tool.id === "video-editor")
  assert.equal(editor.length, 1, "listed once, not also as planned")
  const tool = editor[0]
  assert.equal(tool.status, "available")
  assert.equal(tool.studio, "video")
  assert.equal(tool.category, "video-timeline")
  assert.equal(tool.route, "/tools/video-editor")
  assert.equal(getWorkspaceRoute("/tools/video-editor")?.kind, "tool")
  assert.equal(getWorkspaceRoute("/tools/video-editor")?.planned, undefined)
  assert.ok(tool.execution === "local" && tool.engine.includes("webcodecs") && tool.requires.includes("webcodecs"))
  assert.deepEqual(tool.outputs, ["mp4", "webm"])
  assert.ok(studioTools("video").some((item) => item.id === "video-editor"))
  assert.equal(studioForPath("/tools/video-editor"), "video")
  assert.equal(searchTools("multitrack")[0].id, "video-editor")
  assert.equal(searchTools("video editor")[0].id, "video-editor")
  const forMix = toolsForFiles([{ name: "a.mp4", type: "video/mp4" }, { name: "song.mp3", type: "audio/mpeg" }, { name: "logo.png", type: "image/png" }]).map((item) => item.id)
  assert.ok(forMix.includes("video-editor"))
})

test("the Podcast Editor works, with its own page in the Audio Studio, and is no longer planned", () => {
  const matches = tools.filter((tool) => tool.id === "podcast-editor")
  assert.equal(matches.length, 1, "listed once, not also as planned")
  const tool = matches[0]
  assert.equal(tool.status, "available")
  assert.equal(tool.studio, "audio")
  assert.equal(tool.route, "/tools/podcast-editor")
  assert.equal(getWorkspaceRoute("/tools/podcast-editor")?.kind, "tool")
  assert.equal(getWorkspaceRoute("/tools/podcast-editor")?.planned, undefined)
  assert.equal(getWorkspaceRoute("/tools/podcast-editor")?.studio, "audio")
  assert.equal(studioForPath("/tools/podcast-editor"), "audio")
  assert.ok(studioTools("audio").some((item) => item.id === "podcast-editor"))
  assert.ok(tool.execution === "local" && tool.requires.includes("web-workers") && tool.engine.includes("webcodecs"))
  assert.equal(searchTools("podcast")[0].id, "podcast-editor")
  assert.equal(searchTools("audiogram")[0].id, "podcast-editor")
  assert.ok(toolsForFiles([{ name: "interview.wav", type: "audio/wav" }]).some((item) => item.id === "podcast-editor"))
})

test("pages know their studio", () => {
  assert.equal(studioForPath("/tools/merge-pdfs"), "pdf")
  assert.equal(studioForPath("/tools/page-management"), "pdf")
  assert.equal(studioForPath("/image"), "image")
  assert.equal(studioForPath("/tools/crop-image"), "image")
  assert.equal(studioForPath("/tools/p2p-share"), "files")
  assert.equal(studioForPath("/dashboard"), null)
})

test("dropped files are recognised and matched to tools that can open them", () => {
  assert.deepEqual(formatsOf({ name: "Scan.PDF", type: "" }), ["pdf"])
  assert.deepEqual(formatsOf({ name: "photo.jpeg", type: "image/jpeg" }), ["image", "jpg"])
  assert.deepEqual(formatsOf({ name: "noext", type: "image/heic" }), ["image"])
  assert.deepEqual(formatsOf({ name: "report.docx", type: "" }), ["office", "docx"])
  const forPdf = toolsForFiles([{ name: "a.pdf", type: "application/pdf" }]).map((tool) => tool.id)
  assert.ok(forPdf.includes("merge-pdfs") && forPdf.includes("ocr-pdf"))
  assert.equal(forPdf.at(-1), "p2p-share", "tools that take any file come last")
  const forTwoPhotos = toolsForFiles([{ name: "a.png", type: "image/png" }, { name: "b.jpg", type: "image/jpeg" }]).map((tool) => tool.id)
  assert.ok(forTwoPhotos.includes("images-to-pdf"))
  assert.ok(!forTwoPhotos.includes("merge-pdfs"))
  assert.ok(toolsForFiles([{ name: "slides.pptx", type: "" }]).some((tool) => tool.id === "office-to-pdf"))
})

test("search finds tools by name, keyword and description, best match first", () => {
  assert.equal(searchTools("merge")[0].id, "merge-pdfs")
  assert.equal(searchTools("jpg to pdf")[0].id, "images-to-pdf")
  assert.ok(searchTools("password").some((tool) => tool.id === "protect-pdf"))
  assert.equal(searchTools("nothing like this").length, 0)
  assert.ok(!searchTools("background").some((tool) => tool.status === "planned"), "planned tools aren't search results")
})

test("the old product name is gone from what people see", () => {
  for (const file of ["app/layout.tsx", "components/workspace/app-sidebar.tsx", "lib/navigation/workspace-routes.ts", "features/content-pages/model/pages.ts"]) {
    assert.ok(!readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").includes("Hell Yeah PDF"), file)
  }
})

test("search prefers the studio you're in on a tie, and changes nothing outside a studio", () => {
  const ids = (prefer?: Parameters<typeof searchTools>[2]) => searchTools("image", undefined, prefer).map((tool) => tool.id)
  assert.equal(ids()[0], "images-to-pdf", "no studio: registry order, as before")
  assert.equal(ids(null)[0], "images-to-pdf")
  const inImage = ids("image")
  assert.equal(studioTools("image").some((tool) => tool.id === inImage[0]), true, `${inImage[0]} is an Image Studio tool`)
  assert.ok(inImage.indexOf("images-to-pdf") > inImage.indexOf("image-to-svg"), "Images to PDF comes after the tied Image Studio tools")
  // A better match still wins: the bonus only breaks ties.
  assert.equal(searchTools("merge pdf", undefined, "video")[0].id, "merge-pdfs")
  assert.equal(searchTools("compress", undefined, "video")[0].id, "compress-video")
  assert.equal(searchTools("compress", undefined, "audio")[0].id, "compress-audio")
})

test("Screenshot Studio is one working editor that its studio page opens, with nothing left planned in it", () => {
  assert.deepEqual(studioTools("design").map((tool) => tool.id), ["design-editor"])
  assert.equal(tools.filter((tool) => tool.studio === "design").length, 1, "the planned design tools were folded into the editor")
  assert.equal(studios.find((studio) => studio.id === "design")?.status, "available")
  assert.equal(getWorkspaceRoute("/design")?.planned, undefined)
  assert.equal(getWorkspaceRoute("/tools/design-editor")?.kind, "tool")
  assert.equal(studioForPath("/tools/design-editor"), "design")
  for (const query of ["screenshot beautify", "og image", "code image", "thumbnail", "social graphic", "mockup"]) {
    assert.ok(searchTools(query).some((tool) => tool.id === "design-editor"), query)
  }
})

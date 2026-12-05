import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { SHARE_IMAGE, shareMetadata } from "../../lib/navigation/site.ts"

const publicFile = (path: string) => readFileSync(new URL(`../../public${path}`, import.meta.url))
/** Width and height from a PNG's header. */
const pngSize = (bytes: Buffer) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) })

test("every page's share tags keep the site name, type and picture", () => {
  const { openGraph, twitter } = shareMetadata({ title: "Merge PDFs · HellYeah", description: "Combine PDFs.", path: "/tools/merge-pdfs" })
  assert.deepEqual(openGraph, { siteName: "HellYeah", type: "website", title: "Merge PDFs · HellYeah", description: "Combine PDFs.", url: "/tools/merge-pdfs", images: [SHARE_IMAGE] })
  assert.deepEqual(twitter, { card: "summary_large_image", title: "Merge PDFs · HellYeah", description: "Combine PDFs.", images: [SHARE_IMAGE] })
})

test("the share picture is a 1200×630 PNG", () => {
  assert.deepEqual(pngSize(publicFile(SHARE_IMAGE.url)), { width: SHARE_IMAGE.width, height: SHARE_IMAGE.height })
})

test("the manifest and Apple icons are PNGs of the sizes they claim", () => {
  const manifest = readFileSync(new URL("../../app/manifest.ts", import.meta.url), "utf8")
  const icons = [...manifest.matchAll(/src: "([^"]+)", sizes: "(\d+)x(\d+)"/g)]
  assert.equal(icons.length, 3)
  assert.match(manifest, /purpose: "maskable"/)
  assert.match(manifest, /start_url: "\/dashboard"/)
  for (const [, src, width, height] of icons) assert.deepEqual(pngSize(publicFile(src)), { width: Number(width), height: Number(height) }, src)
  assert.deepEqual(pngSize(publicFile("/brand/apple-touch-icon.png")), { width: 180, height: 180 })
})

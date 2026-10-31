// Measures how small a scanned page gets at each image setting, and whether OCR can still read it.
// Run: node --experimental-strip-types scripts/compression-benchmark.ts
// Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use an installed Chrome. JPEG encoding happens in that browser,
// so the bytes match what the compression worker produces.
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { chromium } from "@playwright/test"
import { createWorker, OEM } from "tesseract.js"

import { LADDER } from "../lib/document-runtime/engines/pdf-lib-compress.ts"

const require = createRequire(import.meta.url)

// The real ladder, then settings below its floor to show where reading starts to fail.
const rungs = [
  ...LADDER,
  { quality: 0.45, maxDimension: 1240 },
  { quality: 0.4, maxDimension: 1000 },
]

const lines = [
  "TAX INVOICE No. INV-2026-0417 dated 14 March 2026",
  "GSTIN 27AAPFU0939F1ZV Bhiwandi Thane Maharashtra 421302",
  "Steel brackets 240 units at 118.50 each amount 28440.00",
  "Freight and handling charges 1250.00 CGST 9% 2672.10",
  "SGST 9% 2672.10 total payable 35034.20 due by 13 April 2026",
  "Reply to show cause notice reference ZD2703260012345",
  "Annexure B contains the bank statement for April to June",
  "Authorised signatory Priya Kulkarni for Shree Fabricators LLP",
]

const pages = [
  { dpi: 300, pointSize: 10 },
  { dpi: 300, pointSize: 8 },
  { dpi: 200, pointSize: 10 },
  { dpi: 200, pointSize: 8 },
]

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9.%]+/g, " ").split(" ").map((word) => word.replace(/\.$/, "")).filter(Boolean)

function accuracy(expected: string[], read: string[]) {
  const pool = new Map<string, number>()
  for (const word of read) pool.set(word, (pool.get(word) ?? 0) + 1)
  let found = 0
  for (const word of expected) {
    const left = pool.get(word) ?? 0
    if (left > 0) { found += 1; pool.set(word, left - 1) }
  }
  return found / expected.length
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
const page = await browser.newPage()
const ocr = await createWorker("eng", OEM.LSTM_ONLY, { langPath: join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int"), gzip: true, cacheMethod: "none" })

const expectedWords = normalise(lines.join(" "))
const expectedNumbers = expectedWords.filter((word) => /\d/.test(word))
console.log("| Scan | Setting | Bytes | Of original | Words read | Numbers read |")
console.log("| --- | --- | ---: | ---: | ---: | ---: |")

for (const { dpi, pointSize } of pages) {
  const results: Array<{ jpeg: string; bytes: number }> = await page.evaluate(async ({ dpi, pointSize, lines, rungs }) => {
    const width = Math.round(8.27 * dpi)
    const height = Math.round(11.69 * dpi)
    const scan = new OffscreenCanvas(width, height)
    const context = scan.getContext("2d")!
    context.fillStyle = "#f7f6f2"
    context.fillRect(0, 0, width, height)
    context.filter = "blur(0.5px)"
    context.fillStyle = "#1c1c1c"
    context.font = `${(pointSize / 72) * dpi}px Arial, Helvetica, sans-serif`
    context.translate(width / 2, height / 2)
    context.rotate(0.004)
    context.translate(-width / 2, -height / 2)
    lines.forEach((line, index) => context.fillText(line, dpi * 0.8, dpi * 1.2 + index * (pointSize / 72) * dpi * 1.8))
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.filter = "none"
    const pixels = context.getImageData(0, 0, width, height)
    let seed = 11
    for (let index = 0; index < pixels.data.length; index += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const grain = ((seed >> 16) % 13) - 6
      for (let channel = 0; channel < 3; channel += 1) pixels.data[index + channel] = Math.max(0, Math.min(255, pixels.data[index + channel] + grain))
    }
    context.putImageData(pixels, 0, 0)
    const encode = async (canvas: OffscreenCanvas, quality: number) => {
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ""
      for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
      return { jpeg: btoa(binary), bytes: bytes.length }
    }
    const original = await encode(scan, 0.92)
    const decoded = await createImageBitmap(await scan.convertToBlob({ type: "image/jpeg", quality: 0.92 }))
    const outputs = [original]
    for (const rung of rungs) {
      const scale = Math.min(1, rung.maxDimension / Math.max(width, height))
      const target = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
      const targetContext = target.getContext("2d")!
      targetContext.imageSmoothingQuality = "high"
      targetContext.drawImage(decoded, 0, 0, target.width, target.height)
      outputs.push(await encode(target, rung.quality))
    }
    return outputs
  }, { dpi, pointSize, lines, rungs })

  const original = results[0].bytes
  for (let index = 0; index < results.length; index += 1) {
    const { data } = await ocr.recognize(Buffer.from(results[index].jpeg, "base64"))
    const read = normalise(data.text)
    const setting = index === 0 ? "scanner original (JPEG 92%)" : `${Math.round(rungs[index - 1].quality * 100)}%, ${rungs[index - 1].maxDimension} px`
    const words = accuracy(expectedWords, read)
    const numbers = accuracy(expectedNumbers, read)
    console.log(`| ${dpi} dpi, ${pointSize} pt | ${setting} | ${results[index].bytes.toLocaleString("en-US")} | ${Math.round((results[index].bytes / original) * 100)}% | ${Math.round(words * 100)}% | ${Math.round(numbers * 100)}% |`)
  }
}

await ocr.terminate()
await browser.close()

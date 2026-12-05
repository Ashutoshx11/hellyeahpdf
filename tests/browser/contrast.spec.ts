import { expect, test, type Page } from "@playwright/test"
// The plain Playwright `test`: studio pages have server-rendered links that never "hydrate", and colour doesn't wait
// for React, so only the editors below wait for it (whenInteractive) before their controls are used.
import { whenInteractive } from "./support/test"

import { makeWav } from "./support/audio"
import { contrastFailures } from "./support/contrast"
import { makeVideo, serveMediabunny } from "./support/media"

// WCAG AA contrast (4.5:1 text, 3:1 large text and icons) on the key screens in both themes, including the timeline
// clips' labels on every clip tone, plus the 3:1 edges of form fields, focus rings and the timeline playhead.

async function expectReadable(page: Page, what: string, scope?: string) {
  const failures = await contrastFailures(page, scope)
  expect(failures, `${what}: ${JSON.stringify(failures, null, 1)}`).toEqual([])
}

/** Non-text contrast of the tokens that draw UI edges, against the surfaces they sit on. */
async function tokenRatios(page: Page) {
  return page.evaluate(() => {
    const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!
    const rgb = (css: string) => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)] }
    const lum = (c: number[]) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const token = (name: string) => rgb(getComputedStyle(document.documentElement).getPropertyValue(name))
    const ratio = (a: string, b: string) => { const [x, y] = [lum(token(a)), lum(token(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
    return {
      "input on background": ratio("--input", "--background"),
      "input on main surface": ratio("--input", "--chat-background"),
      "input on card": ratio("--input", "--card"),
      "focus ring": ratio("--ring", "--background"),
      "playhead on main surface": ratio("--timeline-playhead", "--chat-background"),
    }
  })
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: text, icons and UI edges meet WCAG AA`, async ({ page, context }) => {
    test.setTimeout(120_000)
    await serveMediabunny(context)
    await context.addInitScript((value) => localStorage.setItem("theme", value), theme)

    for (const path of ["/dashboard", "/pdf", "/video", "/tools/workflow-builder", "/product", "/tools/screen-recorder", "/tools/device-mockups", "/design"]) {
      await page.goto(path)
      await page.evaluate(() => document.fonts.ready)
      await expectReadable(page, path)
    }
    for (const [name, value] of Object.entries(await tokenRatios(page))) expect(value, name).toBeGreaterThanOrEqual(3)

    // The command palette.
    await page.goto("/dashboard")
    const palette = page.getByRole("dialog", { name: "Search everything" })
    await expect(async () => {
      if (!(await palette.isVisible())) await page.keyboard.press("Control+k")
      await expect(palette).toBeVisible({ timeout: 1000 })
    }).toPass()
    // It fades in; measure the colours it settles on, not a frame of the fade.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity).map((animation) => animation.finished.catch(() => {}))))
    await expectReadable(page, "command palette", '[role="dialog"]')
    await page.keyboard.press("Escape")

    // The Video Editor with a clip of every kind (video, image, title, audio), one of them selected.
    await page.goto("/tools/video-editor")
    await page.waitForFunction(() => {
      const input = document.querySelector('input[aria-label="Choose media files"]')
      return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
    })
    const still = Buffer.from(await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(64, 36)
      canvas.getContext("2d")!.fillRect(0, 0, 64, 36)
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
      return btoa(String.fromCharCode(...bytes))
    }), "base64")
    const media = [
      { name: "clip.mp4", buffer: await makeVideo(page, { container: "mp4", video: "avc", audio: null, width: 160, height: 90, seconds: 1, fps: 10, pattern: "solid" }), mimeType: "video/mp4" },
      { name: "still.png", buffer: still, mimeType: "image/png" },
      { name: "tone.wav", buffer: makeWav([{ seconds: 2, hz: 440, amplitude: 0.3 }]), mimeType: "audio/wav" },
    ]
    await page.locator('input[aria-label="Choose media files"]').setInputFiles(media)
    await expect(page.locator("li[data-media-name]")).toHaveCount(media.length, { timeout: 30_000 })
    for (const file of media) await page.getByRole("button", { name: `Add ${file.name} to the timeline` }).click()
    await page.getByRole("button", { name: "Title", exact: true }).click()
    await expect(page.locator("[data-clip-id]")).toHaveCount(4)
    await expectReadable(page, "video editor")

    // The Podcast Editor with clips on a voice and a music track.
    await page.goto("/tools/podcast-editor")
    await whenInteractive(page)
    for (const track of ["Host", "Music"]) {
      const chooser = page.waitForEvent("filechooser")
      await page.getByRole("button", { name: `Add audio to ${track}` }).click()
      await (await chooser).setFiles([{ name: `${track}.wav`, buffer: makeWav([{ seconds: 2, hz: 330, amplitude: 0.3 }]), mimeType: "audio/wav" }])
    }
    await expect(page.getByTestId("clip")).toHaveCount(2, { timeout: 30_000 })
    await expect(page.getByTestId("clip-loading")).toHaveCount(0, { timeout: 30_000 })
    await expectReadable(page, "podcast editor")
  })
}

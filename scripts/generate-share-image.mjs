// Renders the share image (public/brand/og-image.png, 1200 × 630): the headline on the left and a real
// screenshot of the app on the right. Run it after the dashboard or the wording changes, and commit the PNG.
// It needs a running build of the site to photograph:
//
//   npm run build && npx next start -p 3405
//   node scripts/generate-share-image.mjs [http://localhost:3405]
//
// Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a Chromium other than Playwright's own. The text is set in Geist
// from @fontsource-variable/geist, so the output doesn't depend on the fonts installed on the machine.

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { chromium } from "@playwright/test"

const root = join(import.meta.dirname, "..")
const site = (process.argv[2] ?? "http://localhost:3405").replace(/\/$/, "")
const out = join(root, "public", "brand", "og-image.png")

const OG = { width: 1200, height: 630 }
const RED = "#e5263b"

const dataUrl = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString("base64")}`
const geist = dataUrl("font/woff2", await readFile(join(root, "node_modules", "@fontsource-variable", "geist", "files", "geist-latin-wght-normal.woff2")))
const mark = dataUrl("image/svg+xml", await readFile(join(root, "app", "icon.svg")))

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
try {
  // The app as people first see it, scrolled to the tools so the picture shows what's inside, not a second headline.
  const app = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" })
  await app.goto(`${site}/dashboard`, { waitUntil: "networkidle" })
  await app.evaluate(() => document.fonts.ready)
  await app.mouse.move(1000, 600)
  await app.mouse.wheel(0, 420)
  await app.waitForTimeout(900)
  const screenshot = dataUrl("image/png", await app.screenshot())
  await app.close()

  const page = await browser.newPage({ viewport: OG, deviceScaleFactor: 1 })
  await page.setContent(shareImage(screenshot))
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => [...document.images].every((image) => image.complete))
  await page.screenshot({ path: out })
  console.log("public/brand/og-image.png")
} finally {
  await browser.close()
}

function shareImage(screenshot) {
  return `<!doctype html><html><head><style>
  @font-face { font-family: Geist; src: url(${geist}) format("woff2"); font-weight: 100 900; }
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${OG.width}px; height: ${OG.height}px; overflow: hidden; }
  body { position: relative; background: #09090b; color: #fafafa; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased;
    display: flex; flex-direction: column; align-items: center; }

  /* One soft light from above, and a faint warmth of the brand red under the app. Nothing else. */
  .light { position: absolute; inset: 0; background: radial-gradient(ellipse 55% 60% at 50% 0%, rgba(255,255,255,.075), transparent 100%); }
  .warm { position: absolute; left: 50%; top: 300px; width: 1100px; height: 500px; transform: translateX(-50%); border-radius: 50%;
    background: radial-gradient(closest-side, ${RED}26, transparent); }
  .edge { position: absolute; left: 50%; top: 318px; width: 760px; height: 1px; transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, ${RED}cc 50%, transparent); box-shadow: 0 0 18px 1px ${RED}66; }

  .brand { position: relative; margin-top: 54px; display: flex; align-items: center; gap: 10px; font-size: 22px; font-weight: 600; letter-spacing: -.01em; color: #e4e4e7; }
  .brand img { width: 30px; height: 30px; }
  h1 { position: relative; margin-top: 26px; text-align: center; font-size: 62px; line-height: 1.04; font-weight: 700; letter-spacing: -.045em; }
  h1 span { color: #71717a; }

  /* The app, flat and square-on, rising from the bottom edge. */
  .window { position: absolute; left: 50%; top: 318px; width: 1000px; transform: translateX(-50%); border-radius: 14px 14px 0 0; overflow: hidden;
    border: 1px solid rgba(255,255,255,.12); border-bottom: 0; background: #0e0e10;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.08); }
  .window img { display: block; width: 100%; opacity: .96; }
  .fade { position: absolute; left: 0; right: 0; bottom: 0; height: 110px; background: linear-gradient(rgba(9,9,11,0), #09090b 92%); }
  </style></head><body>
  <div class="light"></div>
  <div class="warm"></div>
  <div class="brand"><img src="${mark}" alt="">HellYeah</div>
  <h1>Make anything.<br><span>Right in your browser.</span></h1>
  <div class="window"><img src="${screenshot}" alt=""></div>
  <div class="edge"></div>
  <div class="fade"></div>
  </body></html>`
}

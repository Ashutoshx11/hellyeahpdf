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
  body { position: relative; background: #0b0b0c; color: #fafafa; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }

  /* A faint dot grid that fades out towards the edges, and the brand red glowing behind the app. */
  .grid { position: absolute; inset: 0; background-image: radial-gradient(rgba(255,255,255,.09) 1px, transparent 1.2px); background-size: 24px 24px;
    mask-image: radial-gradient(ellipse 70% 80% at 30% 45%, #000 20%, transparent 75%); }
  .glow { position: absolute; width: 900px; height: 700px; right: -260px; bottom: -330px; border-radius: 50%;
    background: radial-gradient(closest-side, ${RED}88, ${RED}22 55%, transparent); filter: blur(20px); }
  .glow.small { width: 520px; height: 420px; left: -220px; top: -240px; right: auto; bottom: auto; background: radial-gradient(closest-side, ${RED}33, transparent); }

  .copy { position: absolute; left: 72px; top: 64px; bottom: 64px; width: 620px; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 650; letter-spacing: -.02em; }
  .brand img { width: 52px; height: 52px; filter: drop-shadow(0 6px 18px ${RED}66); }
  h1 { margin-top: auto; font-size: 82px; line-height: .98; font-weight: 800; letter-spacing: -.055em; }
  h1 span { color: ${RED}; }
  p { margin-top: 22px; max-width: 560px; font-size: 24px; line-height: 1.38; color: #a1a1aa; letter-spacing: -.01em; }
  .tags { margin-top: 30px; display: flex; gap: 8px; }
  .tags b { font-weight: 550; font-size: 16px; color: #d4d4d8; padding: 6px 13px; border-radius: 999px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); }

  /* The app in a window, tipped back a little and running off the right and bottom edges. */
  .stage { position: absolute; left: 700px; top: 84px; perspective: 1800px; }
  .window { width: 900px; position: relative; border-radius: 16px; overflow: hidden; background: #111; border: 1px solid rgba(255,255,255,.14);
    box-shadow: 0 0 0 1px rgba(0,0,0,.6), 0 40px 120px rgba(0,0,0,.7), 0 0 80px ${RED}33;
    transform: rotateY(-14deg) rotateX(4deg) rotateZ(1deg); transform-origin: left center; }
  .bar { height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 14px; background: #161618; border-bottom: 1px solid rgba(255,255,255,.08); }
  .bar i { width: 11px; height: 11px; border-radius: 50%; background: #3f3f46; }
  .bar u { margin-left: 18px; flex: 0 0 300px; height: 20px; border-radius: 6px; background: rgba(255,255,255,.06); text-decoration: none;
    font: 500 11px/20px Geist, sans-serif; color: #8b8b93; text-align: center; }
  .window img { display: block; width: 100%; }
  .fade { position: absolute; left: 0; right: 0; bottom: 0; height: 120px; background: linear-gradient(transparent, #0b0b0c); }
  </style></head><body>
  <div class="grid"></div>
  <div class="glow"></div>
  <div class="glow small"></div>
  <div class="stage"><div class="window"><div class="bar"><i></i><i></i><i></i><u>${new URL(site).host === "localhost:3405" ? "hellyeahpdf.vercel.app" : new URL(site).host}</u></div><img src="${screenshot}" alt=""></div></div>
  <div class="fade"></div>
  <div class="copy">
    <div class="brand"><img src="${mark}" alt="">HellYeah</div>
    <h1>Make anything.<br>In your browser<span>.</span></h1>
    <p>PDFs, photos, video, audio and design. Free, and your files never leave your device.</p>
    <div class="tags"><b>PDF</b><b>Image</b><b>Video</b><b>Audio</b><b>Design</b><b>Whiteboard</b></div>
  </div>
  </body></html>`
}

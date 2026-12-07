import { readFile } from "node:fs/promises"
import { expect, test, whenInteractive, type Browser, type Page } from "./support/test"

import { startNostrRelay } from "./support/nostr-relay"

// Live boards meet through a local relay instead of the public ones, as in the P2P File Share tests.
const RELAYS_KEY = "hell-yeah-pdf-p2p-relays"
let relay: Awaited<ReturnType<typeof startNostrRelay>>

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } })
test.beforeAll(async () => { relay = await startNostrRelay() })
test.afterAll(async () => relay.close())

const errors = new Map<Page, string[]>()
function watch(page: Page) {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
}
test.beforeEach(async ({ page }) => {
  watch(page)
  await page.addInitScript(() => localStorage.setItem("hell-yeah-pdf-ask-file-name", "0"))
})
test.afterEach(async () => {
  for (const [, list] of errors) expect(list, "no uncaught errors").toEqual([])
  errors.clear()
})

const board = (page: Page, count: number) => page.getByRole("img", { name: `Whiteboard with ${count} ${count === 1 ? "item" : "items"}` })

async function open(page: Page) {
  await page.goto("/tools/whiteboard")
  await expect(page.getByTestId("whiteboard-stage")).toBeVisible()
  await expect(page.getByText("Your board is empty")).toBeVisible()
}

/** Drags across the board, in page coordinates relative to the board's top-left. */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 8) {
  const box = (await page.getByTestId("whiteboard-stage").boundingBox())!
  await page.mouse.move(box.x + from[0], box.y + from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps })
  await page.mouse.up()
}

async function clickAt(page: Page, at: [number, number], options?: Parameters<Page["mouse"]["click"]>[2]) {
  const box = (await page.getByTestId("whiteboard-stage").boundingBox())!
  await page.mouse.click(box.x + at[0], box.y + at[1], options)
}

test("draw shapes, a stroke, text and a sticky note; undo and redo; the board survives a reload", async ({ page }) => {
  await open(page)
  await page.getByRole("button", { name: "Rectangle" }).click()
  await drag(page, [200, 150], [360, 260])
  await expect(board(page, 1)).toBeVisible()

  await page.getByRole("button", { name: "Pen" }).click()
  await drag(page, [420, 150], [560, 240], 15)
  await expect(board(page, 2)).toBeVisible()

  await page.keyboard.press("a")
  await drag(page, [200, 320], [380, 360])
  await expect(board(page, 3)).toBeVisible()

  await page.keyboard.press("t")
  await clickAt(page, [450, 320])
  await page.getByRole("textbox", { name: "Text" }).fill("Hello board")
  await page.keyboard.press("Escape")
  await expect(board(page, 4)).toBeVisible()
  await expect(page.getByTestId("whiteboard-stage").locator("text")).toContainText("Hello board")

  await page.keyboard.press("n")
  await clickAt(page, [700, 300])
  await page.getByRole("textbox", { name: "Note text" }).fill("Sticky idea")
  await page.keyboard.press("Escape")
  await expect(board(page, 5)).toBeVisible()

  // Empty text boxes don't stay behind.
  await page.keyboard.press("t")
  await clickAt(page, [300, 450])
  await page.keyboard.press("Escape")
  await expect(board(page, 5)).toBeVisible()

  await page.keyboard.press("Control+z")
  await expect(board(page, 4)).toBeVisible()
  await page.keyboard.press("Control+Shift+z")
  await expect(board(page, 5)).toBeVisible()
  await page.getByRole("button", { name: "Undo" }).click()
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(board(page, 3)).toBeVisible()
  await page.getByRole("button", { name: "Redo" }).click()
  await page.getByRole("button", { name: "Redo" }).click()
  await expect(board(page, 5)).toBeVisible()

  await page.waitForTimeout(700)
  await page.reload()
  await expect(board(page, 5)).toBeVisible()
  await expect(page.getByTestId("whiteboard-stage").locator("text").first()).toBeVisible()
})

test("select, move, restyle, duplicate, delete and select by dragging a box", async ({ page }) => {
  await open(page)
  await page.keyboard.press("r")
  await drag(page, [200, 200], [300, 280])
  await page.keyboard.press("v")
  // Clicking an unfilled rectangle's edge selects it; the style panel shows for it.
  await clickAt(page, [200, 240])
  await expect(page.getByTestId("selection-handles")).toBeVisible()
  const before = await page.getByTestId("whiteboard-stage").locator("svg g rect").first().getAttribute("x")
  await drag(page, [200, 240], [260, 300])
  await expect.poll(() => page.getByTestId("whiteboard-stage").locator("svg g rect").first().getAttribute("x")).not.toBe(before)

  await page.getByRole("group", { name: "Style" }).getByRole("button", { name: "Red" }).click()
  await expect(page.getByTestId("whiteboard-stage").locator("svg g rect").first()).toHaveAttribute("stroke", /#e03131|#ff6b6b/)
  await page.getByRole("button", { name: "Solid" }).click()

  await page.keyboard.press("Control+d")
  await expect(board(page, 2)).toBeVisible()
  await page.keyboard.press("Delete")
  await expect(board(page, 1)).toBeVisible()

  // A box around everything selects it; Delete takes it all; Undo brings it back.
  await clickAt(page, [40, 600])
  await drag(page, [20, 120], [600, 560])
  await expect(page.getByTestId("selection-handles")).toBeVisible()
  await page.keyboard.press("Backspace")
  await expect(board(page, 0)).toBeVisible()
  await page.keyboard.press("Control+z")
  await expect(board(page, 1)).toBeVisible()
})

test("the eraser and zoom controls", async ({ page }) => {
  await open(page)
  await page.keyboard.press("p")
  await drag(page, [200, 200], [400, 200], 12)
  await page.keyboard.press("p")
  await drag(page, [200, 300], [400, 300], 12)
  await expect(board(page, 2)).toBeVisible()
  await page.keyboard.press("e")
  await drag(page, [300, 180], [300, 220])
  await expect(board(page, 1)).toBeVisible()

  await page.getByRole("button", { name: "Zoom in" }).click()
  await expect(page.getByTestId("zoom-level")).toHaveText("120%")
  await page.getByRole("button", { name: "Reset zoom" }).click()
  await expect(page.getByTestId("zoom-level")).toHaveText("100%")
  await page.keyboard.press("Control+=")
  await expect(page.getByTestId("zoom-level")).not.toHaveText("100%")
})

async function download(page: Page, item: string) {
  const event = page.waitForEvent("download")
  await page.getByRole("button", { name: "Export" }).click()
  await page.getByRole("menuitem", { name: item }).click()
  const file = await event
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

test("export PNG, SVG and a board file, clear the board, and open the file again", async ({ page }) => {
  await open(page)
  await page.keyboard.press("o")
  await drag(page, [200, 200], [320, 300])
  await page.keyboard.press("t")
  await clickAt(page, [400, 250])
  await page.getByRole("textbox", { name: "Text" }).fill("<b>not html</b>")
  await page.keyboard.press("Escape")
  await expect(board(page, 2)).toBeVisible()

  const png = await download(page, "PNG image")
  expect(png.name).toBe("whiteboard.png")
  expect([...png.bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const svg = await download(page, "SVG image")
  expect(svg.name).toBe("whiteboard.svg")
  expect(svg.bytes.toString()).toContain("<ellipse")
  expect(svg.bytes.toString()).toContain("&lt;b&gt;not html&lt;/b&gt;")
  const file = await download(page, "Board file (.json)")
  expect(file.name).toBe("whiteboard.json")
  expect(JSON.parse(file.bytes.toString()).elements).toHaveLength(2)

  await page.getByRole("button", { name: "Export" }).click()
  await page.getByRole("menuitem", { name: "Clear board" }).click()
  await expect(board(page, 0)).toBeVisible()

  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: "whiteboard.json", mimeType: "application/json", buffer: file.bytes })
  await expect(board(page, 2)).toBeVisible()
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({ name: "junk.json", mimeType: "application/json", buffer: Buffer.from("{\"hello\":1}") })
  await expect(page.getByText("Couldn’t open that file")).toBeVisible()
  await expect(board(page, 2)).toBeVisible()
})

async function person(browser: Browser, baseURL: string) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: RELAYS_KEY, value: JSON.stringify([relay.url]) }] }] },
  })
  const page = await context.newPage()
  watch(page)
  return page
}

test("two people draw on one board live, see each other's pointer, and a guest's own board comes back after", async ({ browser, baseURL }) => {
  test.setTimeout(90_000)
  const host = await person(browser, baseURL!)
  const guest = await person(browser, baseURL!)
  try {
    await open(host)
    await host.keyboard.press("r")
    await drag(host, [200, 200], [320, 280])
    await expect(board(host, 1)).toBeVisible()

    // The guest has a drawing of their own first; it must never reach the host.
    await open(guest)
    await guest.keyboard.press("p")
    await drag(guest, [500, 500], [600, 520], 10)
    await guest.keyboard.press("p")
    await drag(guest, [500, 560], [600, 580], 10)
    await expect(board(guest, 2)).toBeVisible()

    await host.getByRole("button", { name: "Draw together" }).click()
    await host.getByRole("button", { name: "Start live board" }).click()
    const code = (await host.getByTestId("live-code").textContent())!.trim()
    expect(code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/)

    await guest.goto(`/tools/whiteboard#join=${code}`)
    await whenInteractive(guest)
    await guest.getByRole("button", { name: "Join board" }).click()
    await expect(board(guest, 1)).toBeVisible({ timeout: 30_000 })
    await expect(host.getByText("2 people on this board.")).toBeVisible({ timeout: 30_000 })
    await host.keyboard.press("Escape")
    await expect(board(host, 1)).toBeVisible()

    // Changes go both ways.
    await guest.keyboard.press("o")
    await drag(guest, [400, 200], [480, 260])
    await expect(board(host, 2)).toBeVisible()
    await host.keyboard.press("n")
    await clickAt(host, [700, 300])
    await host.getByRole("textbox", { name: "Note text" }).fill("From the host")
    await host.keyboard.press("Escape")
    await expect(board(guest, 3)).toBeVisible()
    // The note wraps onto two lines, one <tspan> each.
    await expect(guest.getByTestId("whiteboard-stage").locator("tspan")).toHaveText(["From the", "host"])

    // Undo takes back only your own change, for everyone.
    await guest.keyboard.press("Control+z")
    await expect(board(host, 2)).toBeVisible()
    await expect(board(guest, 2)).toBeVisible()

    // Pointers show on the other screen.
    const box = (await guest.getByTestId("whiteboard-stage").boundingBox())!
    await guest.mouse.move(box.x + 300, box.y + 300)
    await guest.mouse.move(box.x + 320, box.y + 310, { steps: 4 })
    await expect(host.getByTestId("peer-cursor")).toBeVisible()

    // Leaving brings the guest's own board back, untouched.
    await guest.getByRole("button", { name: "Draw together" }).click()
    await guest.getByRole("button", { name: "Leave", exact: true }).click()
    await expect(board(guest, 2)).toBeVisible()
    await expect(host.getByTestId("peer-cursor")).toHaveCount(0, { timeout: 30_000 })
    await expect(board(host, 2)).toBeVisible()
  } finally {
    await host.context().close()
    await guest.context().close()
  }
})

test("three people: a late joiner gets the whole board, everyone sees who's here, and the board carries on when the host stops", async ({ browser, baseURL }) => {
  test.setTimeout(120_000)
  const host = await person(browser, baseURL!)
  const first = await person(browser, baseURL!)
  const late = await person(browser, baseURL!)
  try {
    await open(host)
    await host.getByRole("button", { name: "Draw together" }).click()
    await host.getByRole("button", { name: "Start live board" }).click()
    const link = await host.getByRole("textbox", { name: "Invite link" }).inputValue()
    expect(link).toMatch(/\/tools\/whiteboard#join=[0-9A-Z-]{19}$/)
    await host.keyboard.press("Escape")
    await expect(host.getByTestId("live-pill")).toContainText("Waiting for others")

    for (const guest of [first, late]) {
      if (guest === late) {
        // Some drawing happens before the late joiner arrives.
        await first.keyboard.press("r")
        await drag(first, [200, 200], [300, 260])
        await host.keyboard.press("p")
        await drag(host, [400, 400], [520, 430], 10)
        await expect(board(host, 2)).toBeVisible()
      }
      await guest.goto(new URL(link).pathname + new URL(link).hash)
      await whenInteractive(guest)
      await guest.getByRole("button", { name: "Join board" }).click()
      await expect(guest.getByTestId("live-pill")).not.toContainText("Connecting", { timeout: 30_000 })
    }
    await expect(board(late, 2)).toBeVisible({ timeout: 30_000 })
    for (const page of [host, first, late]) await expect(page.getByTestId("live-pill")).toContainText("3 here", { timeout: 30_000 })

    // The host stops; the two guests are still connected to each other and keep drawing together.
    await host.getByTestId("live-pill").click()
    await host.getByRole("button", { name: "Stop live board" }).click()
    await expect(host.getByTestId("live-pill")).toHaveCount(0)
    await expect(board(host, 2)).toBeVisible()
    for (const page of [first, late]) await expect(page.getByTestId("live-pill")).toContainText("2 here", { timeout: 30_000 })
    await late.keyboard.press("o")
    await drag(late, [600, 200], [700, 280])
    await expect(board(first, 3)).toBeVisible()
    await expect(board(host, 2)).toBeVisible()

    // Leaving with a copy keeps the shared board as your own.
    await first.getByTestId("live-pill").click()
    await first.getByRole("button", { name: "Leave and keep a copy" }).click()
    await expect(first.getByTestId("live-pill")).toHaveCount(0)
    await expect(board(first, 3)).toBeVisible()
  } finally {
    for (const page of [host, first, late]) await page.context().close()
  }
})

test("names, the laser pointer, and jumping to someone on a live board", async ({ browser, baseURL }) => {
  test.setTimeout(90_000)
  const host = await person(browser, baseURL!)
  const guest = await person(browser, baseURL!)
  try {
    await open(host)
    await host.getByRole("button", { name: "Draw together" }).click()
    await host.getByRole("button", { name: "Start live board" }).click()
    const code = (await host.getByTestId("live-code").textContent())!.trim()

    // The guest names themselves before joining; the name is remembered for next time.
    await guest.goto(`/tools/whiteboard#join=${code}`)
    await whenInteractive(guest)
    await guest.getByRole("textbox", { name: "Your name" }).fill("Ravi")
    await guest.getByRole("button", { name: "Join board" }).click()
    const people = host.getByRole("list", { name: "People on this board" })
    await expect(people).toContainText("Ravi", { timeout: 30_000 })

    // The host names themselves while live; the guest sees the change.
    await host.getByRole("textbox", { name: "Your name" }).fill("Maya")
    await expect(people).toContainText("Maya (you)")
    await guest.getByTestId("live-pill").click()
    await expect(guest.getByRole("list", { name: "People on this board" })).toContainText("Maya", { timeout: 10_000 })
    await guest.keyboard.press("Escape")
    await host.keyboard.press("Escape")

    // Pointers carry the name.
    const box = (await guest.getByTestId("whiteboard-stage").boundingBox())!
    await guest.mouse.move(box.x + 150, box.y + 120)
    await guest.mouse.move(box.x + 160, box.y + 130, { steps: 4 })
    await expect(host.getByTestId("peer-cursor")).toContainText("Ravi")

    // The laser pointer shows on the other screen, fades, and never becomes part of the board.
    await host.keyboard.press("k")
    await expect(host.getByRole("button", { name: "Laser pointer" })).toHaveAttribute("aria-pressed", "true")
    const hostBox = (await host.getByTestId("whiteboard-stage").boundingBox())!
    await host.mouse.move(hostBox.x + 400, hostBox.y + 300)
    await host.mouse.down()
    const flick = (async () => {
      for (let step = 0; step < 60; step++) await host.mouse.move(hostBox.x + 400 + step * 6, hostBox.y + 300 + Math.sin(step / 5) * 40)
    })()
    await expect(guest.getByTestId("laser-trail").locator("line").first()).toBeAttached({ timeout: 10_000 })
    await flick
    await host.mouse.up()
    await expect(guest.getByTestId("laser-trail")).toHaveCount(0, { timeout: 5_000 })
    await expect(host.getByTestId("laser-trail")).toHaveCount(0, { timeout: 5_000 })
    await expect(board(host, 0)).toBeVisible()
    await expect(board(guest, 0)).toBeVisible()

    // Jumping to someone centres the view on their pointer.
    await host.getByTestId("live-pill").click()
    await host.getByRole("button", { name: "Go to Ravi" }).click()
    await expect(host.getByRole("dialog")).toHaveCount(0)
    // (The pointer glides to its new place, so wait for it to settle.)
    await expect.poll(async () => {
      const cursor = (await host.getByTestId("peer-cursor").boundingBox())!
      return Math.max(Math.abs(cursor.x - (hostBox.x + hostBox.width / 2)), Math.abs(cursor.y - (hostBox.y + hostBox.height / 2)))
    }).toBeLessThan(8)
  } finally {
    await host.context().close()
    await guest.context().close()
  }
})

test("the shortcuts sheet, and the style panel folding away on a phone", async ({ page }) => {
  await open(page)
  await page.keyboard.press("Shift+?")
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible()
  await expect(page.getByRole("dialog")).toContainText("Laser pointer")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "Keyboard shortcuts" }).click()
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible()
  await page.keyboard.press("Escape")

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole("button", { name: "Pen", exact: true }).click()
  const style = page.getByRole("group", { name: "Style" })
  await expect(style).toBeHidden()
  await page.getByRole("button", { name: "Colour and stroke" }).click()
  await expect(style).toBeVisible()
  await style.getByRole("button", { name: "Violet" }).click()
  await expect(style.getByRole("button", { name: "Violet" })).toHaveAttribute("aria-pressed", "true")
  // Drawing folds it away again.
  await drag(page, [200, 500], [300, 560], 8)
  await expect(style).toBeHidden()
  await expect(board(page, 1)).toBeVisible()
  await expect(page.getByTestId("whiteboard-stage").locator("path").first()).toHaveAttribute("fill", /#/)
})

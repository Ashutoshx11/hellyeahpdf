import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { expect, test, type Browser, type Page } from "./support/test"
import JSZip from "jszip"

import { startNostrRelay } from "./support/nostr-relay"

// Two browsers on one machine, introduced by a local relay instead of the public ones.
// P2P_PUBLIC_RELAYS=1 uses the real public relays instead, as a manual check.
const RELAYS_KEY = "hell-yeah-pdf-p2p-relays"
const publicRelays = process.env.P2P_PUBLIC_RELAYS === "1"
let relay: Awaited<ReturnType<typeof startNostrRelay>>

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] } })
test.beforeAll(async () => { relay = await startNostrRelay() })
test.afterAll(async () => relay.close())

const errors = new Map<Page, string[]>()

async function device(browser: Browser, baseURL: string) {
  const context = await browser.newContext({
    baseURL,
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: "hell-yeah-pdf-ask-file-name", value: "0" }, ...(publicRelays ? [] : [{ name: RELAYS_KEY, value: JSON.stringify([relay.url]) }])] }] },
  })
  const page = await context.newPage()
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  return page
}

test.afterEach(async () => {
  for (const [page, list] of errors) {
    expect(list, "no uncaught errors").toEqual([])
    await page.context().close().catch(() => {})
  }
  errors.clear()
})

function pattern(size: number, seed: number) {
  const bytes = new Uint8Array(size)
  for (let index = 0; index < size; index++) bytes[index] = (index * 31 + seed) % 251
  return bytes
}

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

const MIB = 1024 * 1024
/** What addGeneratedFile makes: a 1 MiB pattern repeated, cut to size. */
function generated(size: number, seed: number) {
  const chunk = pattern(MIB, seed)
  const out = new Uint8Array(size)
  for (let offset = 0; offset < size; offset += MIB) out.set(chunk.subarray(0, Math.min(MIB, size - offset)), offset)
  return out
}

/** Adds a file made in the page itself, so big files don't have to cross from the test runner. */
async function addGeneratedFile(page: Page, name: string, size: number, seed: number) {
  // Tool pages load as their own chunk; wait until React is listening before handing it the file.
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose files to send"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
  await page.evaluate(({ name, size, seed }) => {
    const MIB = 1024 * 1024
    const chunk = new Uint8Array(MIB)
    for (let index = 0; index < MIB; index++) chunk[index] = (index * 31 + seed) % 251
    // The same chunk repeated, so a 400 MB file costs the page 1 MB.
    const parts: BlobPart[] = Array.from({ length: Math.floor(size / MIB) }, () => chunk)
    if (size % MIB) parts.push(chunk.slice(0, size % MIB))
    const transfer = new DataTransfer()
    transfer.items.add(new File(parts, name, { type: "application/octet-stream" }))
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose files to send"]')!
    input.files = transfer.files
    input.dispatchEvent(new Event("change", { bubbles: true }))
  }, { name, size, seed })
}

async function startSharing(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.goto("/tools/p2p-share")
  if (files.length) await page.getByLabel("Choose files to send").setInputFiles(files)
  return createLink(page)
}

async function createLink(page: Page) {
  await page.getByRole("button", { name: "Create share link" }).click()
  const code = page.getByTestId("share-code")
  await expect(code).toHaveText(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/)
  return (await code.textContent())!
}

async function save(page: Page, name: RegExp | string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name }).first().click()
  const file = await download
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const pdf = { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(pattern(20_000, 1)) }

test("files go from one browser to another through the link, byte for byte, with repeated names kept apart", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  const code = await startSharing(sender, [
    pdf,
    { name: "empty.txt", mimeType: "text/plain", buffer: Buffer.alloc(0) },
    { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(pattern(30_000, 2)) },
  ])
  await expect(sender.getByText("Waiting for someone to open the link…")).toBeVisible()
  await expect(sender.getByRole("img", { name: "QR code for the share link" })).toBeVisible()

  const receiver = await device(browser, baseURL!)
  await receiver.goto(`/tools/p2p-share#join=${code}`)
  await expect(receiver.getByRole("heading", { name: "3 files ready to receive" })).toBeVisible({ timeout: 30_000 })
  await expect(sender.getByText("Connected, choosing files")).toBeVisible()
  await receiver.getByRole("button", { name: /Receive all 3 files/ }).click()
  await expect(receiver.getByRole("heading", { name: "All files received" })).toBeVisible()
  await expect(sender.getByText("Got everything")).toBeVisible()
  await expect(sender.getByRole("progressbar", { name: "Sent to device 1" })).toHaveAttribute("aria-valuenow", "100")

  const first = await save(receiver, "Save report.pdf")
  expect(first.name).toBe("report.pdf")
  expect(sha(first.bytes)).toBe(sha(pdf.buffer))

  const zip = await save(receiver, /Save all 3 files \(ZIP\)/)
  expect(zip.name).toBe("shared-files.zip")
  const archive = await JSZip.loadAsync(zip.bytes)
  expect(Object.keys(archive.files).sort()).toEqual(["empty.txt", "report (2).pdf", "report.pdf"])
  expect(sha(await archive.file("report (2).pdf")!.async("uint8array"))).toBe(sha(pattern(30_000, 2)))
  expect((await archive.file("empty.txt")!.async("uint8array")).length).toBe(0)
})

test("a big file arrives intact with progress on both sides", async ({ browser, baseURL }) => {
  const size = 48 * 1024 * 1024 + 321
  const sender = await device(browser, baseURL!)
  await sender.goto("/tools/p2p-share")
  await addGeneratedFile(sender, "video.mp4", size, 9)
  await expect(sender.getByText("1 file · 48.0 MB")).toBeVisible()
  const code = await createLink(sender)

  const receiver = await device(browser, baseURL!)
  await receiver.goto("/tools/p2p-share")
  await receiver.getByRole("button", { name: "Receive" }).click()
  // Typed the way people read it out: lower case, spaces, an O for a zero.
  await receiver.getByLabel("Share code or link").fill(code.toLowerCase().replaceAll("-", " ").replaceAll("0", "o"))
  await receiver.getByRole("button", { name: "Connect" }).click()
  await receiver.getByRole("button", { name: /Receive file · 48.0 MB/ }).click({ timeout: 30_000 })
  await expect(receiver.getByRole("progressbar", { name: "Received", exact: true })).toBeVisible()
  await expect(receiver.getByRole("heading", { name: "All files received" })).toBeVisible({ timeout: 90_000 })
  await expect(sender.getByText("Got everything")).toBeVisible()
  const file = await save(receiver, "Save video.mp4")
  expect(file.bytes.length).toBe(size)
  expect(sha(file.bytes)).toBe(sha(generated(size, 9)))
})

test("a code that isn't one is explained, and an unused code keeps looking with a hint", async ({ browser, baseURL }) => {
  const receiver = await device(browser, baseURL!)
  await receiver.goto("/tools/p2p-share")
  await receiver.getByRole("button", { name: "Receive" }).click()
  await receiver.getByLabel("Share code or link").fill("hello")
  await receiver.getByRole("button", { name: "Connect" }).click()
  await expect(receiver.getByRole("main").getByRole("alert")).toHaveText(/That isn’t a share code/)

  await receiver.getByLabel("Share code or link").fill("AAAA-BBBB-CCCC-DDDD")
  await receiver.getByRole("button", { name: "Connect" }).click()
  await expect(receiver.getByRole("heading", { name: "Looking for the sender…" })).toBeVisible()
  await expect(receiver.getByText(/Still looking. Check the code is right/)).toBeVisible({ timeout: 25_000 })
  await receiver.getByRole("button", { name: "Disconnect" }).click()
  await expect(receiver.getByLabel("Share code or link")).toBeVisible()
})

test("a broken share link opens Receive and says it isn't a share code", async ({ browser, baseURL }) => {
  const receiver = await device(browser, baseURL!)
  await receiver.goto("/tools/p2p-share#join=abcd")
  await expect(receiver.getByRole("button", { name: "Receive" })).toHaveAttribute("aria-pressed", "true")
  await expect(receiver.getByRole("main").getByRole("alert")).toHaveText(/That isn’t a share code/)
  await expect(receiver.getByLabel("Share code or link")).toHaveValue("abcd")
})

test("stopping the share mid-transfer tells the receiver, and nothing half-done is offered", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  await sender.goto("/tools/p2p-share")
  await addGeneratedFile(sender, "huge.bin", 400 * 1024 * 1024, 3)
  const code = await createLink(sender)
  const receiver = await device(browser, baseURL!)
  await receiver.goto(`/tools/p2p-share#join=${code}`)
  await receiver.getByRole("button", { name: /Receive file/ }).click({ timeout: 30_000 })
  await expect(sender.getByText(/of 400 MB/)).toBeVisible()
  await sender.getByRole("button", { name: "Stop sharing" }).click()
  await expect(receiver.getByRole("main").getByRole("alert")).toHaveText(/stopped sharing before everything arrived/)
  await expect(receiver.getByRole("heading", { name: "Share ended" })).toBeVisible()
  await expect(receiver.getByRole("button", { name: /^Save/ })).toHaveCount(0)
  await expect(sender.getByRole("heading", { name: "Sharing stopped" })).toBeVisible()
})

test("closing the sender's tab mid-transfer keeps the files that already arrived", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  await sender.goto("/tools/p2p-share")
  await sender.getByLabel("Choose files to send").setInputFiles([pdf])
  await addGeneratedFile(sender, "huge.bin", 400 * 1024 * 1024, 4)
  await expect(sender.getByText(/^2 files/)).toBeVisible()
  const code = await createLink(sender)
  const receiver = await device(browser, baseURL!)
  await receiver.goto(`/tools/p2p-share#join=${code}`)
  await receiver.getByRole("button", { name: /Receive all 2 files/ }).click({ timeout: 30_000 })
  await expect(receiver.getByRole("button", { name: "Save report.pdf" })).toBeVisible()
  await sender.close({ runBeforeUnload: false })
  await expect(receiver.getByRole("main").getByRole("alert")).toHaveText(/sender left before everything arrived/, { timeout: 30_000 })
  expect(sha((await save(receiver, "Save report.pdf")).bytes)).toBe(sha(pdf.buffer))
  await expect(receiver.getByRole("button", { name: "Save huge.bin" })).toHaveCount(0)
})

test("the receiver can stop, then receive again; the sender sees both", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  await sender.goto("/tools/p2p-share")
  await addGeneratedFile(sender, "huge.bin", 300 * 1024 * 1024, 5)
  const code = await createLink(sender)
  const receiver = await device(browser, baseURL!)
  await receiver.goto(`/tools/p2p-share#join=${code}`)
  await receiver.getByRole("button", { name: /Receive file/ }).click({ timeout: 30_000 })
  await expect(receiver.getByText(/of 300 MB/)).toBeVisible()
  await receiver.getByRole("button", { name: "Stop receiving" }).click()
  await expect(receiver.getByRole("main").getByRole("alert")).toHaveText(/Stopped\. Files that finished can still be saved/)
  await expect(sender.getByText("Stopped receiving")).toBeVisible()
  await receiver.getByRole("button", { name: /Receive file/ }).click()
  await expect(receiver.getByRole("heading", { name: "All files received" })).toBeVisible({ timeout: 120_000 })
  await expect(sender.getByText("Got everything")).toBeVisible()
})

test("two devices receive at once, and the list updates live while sharing", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  const code = await startSharing(sender, [pdf])
  const one = await device(browser, baseURL!)
  const two = await device(browser, baseURL!)
  await one.goto(`/tools/p2p-share#join=${code}`)
  await two.goto(`/tools/p2p-share#join=${code}`)
  await expect(one.getByRole("heading", { name: "1 file ready to receive" })).toBeVisible({ timeout: 30_000 })
  await expect(two.getByRole("heading", { name: "1 file ready to receive" })).toBeVisible({ timeout: 30_000 })
  await expect(sender.getByRole("list", { name: "Connected devices" }).getByRole("listitem")).toHaveCount(2)

  // Taking every file away leaves receivers waiting; adding one brings them back.
  await sender.getByRole("button", { name: "Remove report.pdf" }).click()
  await expect(one.getByText("Connected. Waiting for the sender’s files…")).toBeVisible()
  await sender.getByLabel("Choose files to send").setInputFiles([{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello there") }])
  await expect(one.getByRole("heading", { name: "1 file ready to receive" })).toBeVisible()
  await expect(one.getByRole("list", { name: "Files on offer" })).toContainText("notes.txt")

  await one.getByRole("button", { name: /Receive file/ }).click()
  await two.getByRole("button", { name: /Receive file/ }).click()
  for (const page of [one, two]) {
    await expect(page.getByRole("heading", { name: "All files received" })).toBeVisible()
    expect((await save(page, "Save notes.txt")).bytes.toString()).toBe("hello there")
  }
  await expect(sender.locator('[data-receiver-status="done"]')).toHaveCount(2)
})

test("a receiver who reloads the link joins again, and the share survives moving around the app", async ({ browser, baseURL }) => {
  const sender = await device(browser, baseURL!)
  const code = await startSharing(sender, [pdf])
  const receiver = await device(browser, baseURL!)
  await receiver.goto(`/tools/p2p-share#join=${code}`)
  await expect(receiver.getByRole("heading", { name: "1 file ready to receive" })).toBeVisible({ timeout: 30_000 })
  await receiver.reload()
  await expect(receiver.getByRole("heading", { name: "1 file ready to receive" })).toBeVisible({ timeout: 30_000 })

  // The sender wanders to another tool and back: still sharing, same code.
  await sender.getByRole("link", { name: "Recent files" }).first().click()
  await expect(sender).toHaveURL(/recent-files/)
  await sender.goBack()
  await expect(sender.getByTestId("share-code")).toHaveText(code)
  await receiver.getByRole("button", { name: /Receive file/ }).click()
  await expect(receiver.getByRole("heading", { name: "All files received" })).toBeVisible()
})

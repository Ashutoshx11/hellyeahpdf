/**
 * Installing the site as an app. Chrome and Edge (and other Chromium browsers) hand the page a
 * `beforeinstallprompt` event when it can be installed; calling its `prompt()` from a click shows the browser's own
 * install dialog. Safari has no such event, so there we explain where its menu item is instead.
 *
 * The listener is added when this module first loads, because the event fires once, early, and a component
 * mounting later would miss it.
 */

type InstallPromptEvent = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

/**
 * - `installed`: running as the installed app, or installed during this visit.
 * - `prompt`: the browser's install dialog can be shown.
 * - `ios`: iPhone or iPad, installed from the Share menu.
 * - `safari`: Safari on a Mac, installed from File › Add to Dock.
 * - `none`: this browser can't install it (Firefox, or Chrome before it has decided).
 * - `unknown`: on the server.
 */
export type InstallState = "installed" | "prompt" | "ios" | "safari" | "none" | "unknown"

let deferred: InstallPromptEvent | null = null
let installedNow = false
let guideOpen = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    deferred = event as InstallPromptEvent
    emit()
  })
  window.addEventListener("appinstalled", () => {
    installedNow = true
    deferred = null
    emit()
  })
  window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", emit)
}

export function subscribeToInstall(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function installState(): InstallState {
  if (typeof window === "undefined") return "unknown"
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (installedNow || standalone) return "installed"
  if (deferred) return "prompt"
  return platformGuide(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)
}

/** Which instructions to show when the browser gives the page no install dialog. Exported for tests. */
export function platformGuide(userAgent: string, platform: string, touchPoints: number): "ios" | "safari" | "none" {
  // iPadOS reports itself as a Mac; the touch screen gives it away.
  if (/iPad|iPhone|iPod/.test(userAgent) || (platform === "MacIntel" && touchPoints > 1)) return "ios"
  // Safari 17 and later on macOS can add any site to the Dock.
  const safari = /Safari\//.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(userAgent)
  const version = Number(/Version\/(\d+)/.exec(userAgent)?.[1] ?? 0)
  return safari && version >= 17 ? "safari" : "none"
}

/** Shows the browser's install dialog, or the instructions where there isn't one. Call it from a click. */
export async function installApp(): Promise<void> {
  const event = deferred
  if (!event) {
    const state = installState()
    if (state === "ios" || state === "safari") setInstallGuideOpen(true)
    return
  }
  // An event's prompt can be shown only once. The browser sends a new one later if this one is dismissed.
  deferred = null
  emit()
  try {
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === "accepted") installedNow = true
  } finally {
    emit()
  }
}

export const installGuideOpen = () => guideOpen

export function setInstallGuideOpen(open: boolean) {
  guideOpen = open
  emit()
}

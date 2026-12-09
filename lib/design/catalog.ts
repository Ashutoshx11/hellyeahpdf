/**
 * What the navigation needs to know about the Screenshot Editor without loading it: where it lives, its templates (names
 * only; the layouts are in features/design-editor/model/templates.ts) and the design that's open, for "Continue".
 * Links carry a hash the editor reads when it opens or, when it's already open, when told to look.
 */

export const DESIGN_PATH = "/design"

export const DESIGN_TEMPLATES: { id: string; label: string; hint: string }[] = [
  { id: "clean", label: "Clean screenshot", hint: "X post · 1600 × 900" },
  { id: "launch", label: "Product launch", hint: "Product Hunt · 1270 × 760" },
  { id: "og", label: "Open Graph card", hint: "Link preview · 1200 × 630" },
  { id: "thumbnail", label: "YouTube thumbnail", hint: "1280 × 720" },
  { id: "app-store", label: "App Store screen", hint: "iPhone 6.9″ · 1320 × 2868" },
  { id: "chrome", label: "Chrome Web Store", hint: "1280 × 800" },
  { id: "feature-trio", label: "Three screenshots", hint: "Feature trio · 1920 × 1080" },
  { id: "instagram", label: "Instagram post", hint: "Portrait · 1080 × 1350" },
  { id: "story", label: "Story", hint: "1080 × 1920" },
  { id: "code", label: "Code snippet", hint: "1600 × 900" },
  { id: "quote", label: "Quote card", hint: "Square · 1080 × 1080" },
  { id: "changelog", label: "Changelog", hint: "1200 × 630" },
]

export const designLinks = {
  new: () => `${DESIGN_PATH}#new`,
  template: (id: string) => `${DESIGN_PATH}#template=${encodeURIComponent(id)}`,
  open: () => DESIGN_PATH,
}

export type DesignIntent = { kind: "new" } | { kind: "template"; id: string } | null

/** What a link's hash asks the editor to do. */
export function readDesignIntent(hash: string): DesignIntent {
  const value = hash.replace(/^#/, "")
  if (value === "new") return { kind: "new" }
  const match = /^template=([a-z0-9-]+)$/.exec(value)
  return match ? { kind: "template", id: match[1] } : null
}

/** Sent after a link above is followed while the editor is already open (only the hash changes then). */
export const DESIGN_INTENT_EVENT = "hell-yeah-design-intent"
export function announceDesignIntent() {
  window.setTimeout(() => window.dispatchEvent(new Event(DESIGN_INTENT_EVENT)), 30)
}

/* ------------------------------------------------------- the open design */

const CURRENT_KEY = "hell-yeah-design-current"
const CHANGED = "hell-yeah-design-current-changed"

export type CurrentDesign = { name: string; width: number; height: number; at: string }

/** Remembers the open design's name and size (the design itself is in IndexedDB), for the sidebar. */
export function rememberCurrentDesign(design: CurrentDesign | null) {
  try {
    if (design) window.localStorage.setItem(CURRENT_KEY, JSON.stringify(design))
    else window.localStorage.removeItem(CURRENT_KEY)
    window.dispatchEvent(new Event(CHANGED))
  } catch {
    // Storage can be off; the sidebar then just doesn't show "Continue".
  }
}

export function subscribeToCurrentDesign(callback: () => void) {
  window.addEventListener(CHANGED, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(CHANGED, callback)
    window.removeEventListener("storage", callback)
  }
}

export function currentDesignSnapshot() {
  try { return window.localStorage.getItem(CURRENT_KEY) ?? "" } catch { return "" }
}

export function parseCurrentDesign(raw: string): CurrentDesign | null {
  try {
    const value = JSON.parse(raw) as Partial<CurrentDesign>
    if (typeof value?.name !== "string" || typeof value.width !== "number" || typeof value.height !== "number") return null
    return { name: value.name.slice(0, 120), width: value.width, height: value.height, at: typeof value.at === "string" ? value.at : "" }
  } catch {
    return null
  }
}

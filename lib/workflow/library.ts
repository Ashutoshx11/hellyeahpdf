/**
 * Where saved workflows live (this browser's localStorage; nothing is uploaded) and a light reader for
 * listing them. The builder owns parsing, saving and migrating; the sidebar and the studio page only list.
 */

export const WORKFLOW_KEYS = {
  /** Named node workflows (schema 2 and 3). */
  saved: "hell-yeah-pdf-workflow-graphs",
  /** The open workflow, so a reload brings it back. Passwords are blanked. */
  draft: "hell-yeah-pdf-workflow-draft",
  /** Recipes from the earlier list builder (schema 1); opened as workflows, never rewritten. */
  listRecipes: "hell-yeah-pdf-pdf-recipes",
  /** Scan recipes from the first builder, which hand settings to Scan Document. */
  scanRecipes: "hell-yeah-pdf-workflows",
  /** The scan recipe Scan Document is using. */
  activeScan: "hell-yeah-pdf-active-workflow",
} as const

const CHANGED = "hell-yeah-pdf-workflow-library-changed"

export type SavedSource = "graph" | "list" | "scan"
export type SavedSummary = { id: string; name: string; savedAt: string; source: SavedSource; steps: number }

export function readStore(key: string) {
  try { return window.localStorage.getItem(key) } catch { return null }
}

/** Writes and tells every list on the page. Returns false when the browser refused (storage full or blocked). */
export function writeStore(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    return false
  }
  window.dispatchEvent(new Event(CHANGED))
  return true
}

export function subscribeToWorkflows(callback: () => void) {
  window.addEventListener(CHANGED, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(CHANGED, callback)
    window.removeEventListener("storage", callback)
  }
}

/** One string that changes whenever any stored workflow does, for useSyncExternalStore. */
export function workflowsSnapshot() {
  return [WORKFLOW_KEYS.saved, WORKFLOW_KEYS.listRecipes, WORKFLOW_KEYS.scanRecipes].map((key) => readStore(key) ?? "").join("\u0000")
}

function list(raw: string | null): unknown[] {
  try {
    const value = JSON.parse(raw ?? "[]")
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

/** Every saved workflow, newest first: node workflows, then older recipes that open as workflows. */
export function summarizeSaved(snapshot: string): SavedSummary[] {
  const [saved, listRecipes, scanRecipes] = snapshot.split("\u0000")
  const graphs = list(saved).filter((item) => record(item) && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.nodes))
    .map((item) => item as Record<string, unknown>)
    .map((item): SavedSummary => ({ id: String(item.id), name: String(item.name), savedAt: typeof item.savedAt === "string" ? item.savedAt : "", source: "graph", steps: (item.nodes as unknown[]).length }))
  const ids = new Set(graphs.map((item) => item.id))
  const recipes = list(listRecipes).filter((item) => record(item) && item.schemaVersion === 1 && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.steps) && !ids.has(item.id))
    .map((item) => item as Record<string, unknown>)
    .map((item): SavedSummary => ({ id: String(item.id), name: String(item.name), savedAt: typeof item.savedAt === "string" ? item.savedAt : "", source: "list", steps: (item.steps as unknown[]).length }))
  const scans = list(scanRecipes).filter((item) => record(item) && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.steps) && !ids.has(`scan:${item.id}`))
    .map((item) => item as Record<string, unknown>)
    .map((item): SavedSummary => ({ id: `scan:${String(item.id)}`, name: String(item.name), savedAt: typeof item.savedAt === "string" ? item.savedAt : "", source: "scan", steps: (item.steps as unknown[]).length }))
  return [...graphs.sort((a, b) => b.savedAt.localeCompare(a.savedAt)), ...recipes, ...scans]
}

/** A studio editor's remembered panel layout (see layout.tsx), kept free of React so it can be tested on its own. */

export type PanelPrefs = {
  /** The left panel shows on the right and the right one on the left. */
  swap: boolean
  hideLeft: boolean
  hideRight: boolean
  /** Widths in CSS pixels a person dragged to; unset follows the editor's width. */
  leftWidth?: number
  rightWidth?: number
}

export const PANEL_MIN = 200
export const PANEL_MAX = 520
export const DEFAULT_PREFS: PanelPrefs = { swap: false, hideLeft: false, hideRight: false }
export const STORAGE_PREFIX = "studio-editor-layout:"

const clampWidth = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, value))) : undefined)

/** Reads remembered choices, dropping anything that isn't one. */
export function parsePanelPrefs(raw: string | null): PanelPrefs {
  if (!raw) return DEFAULT_PREFS
  try {
    const value = JSON.parse(raw) as Partial<PanelPrefs> | null
    if (!value || typeof value !== "object") return DEFAULT_PREFS
    return {
      swap: value.swap === true,
      hideLeft: value.hideLeft === true,
      hideRight: value.hideRight === true,
      leftWidth: clampWidth(value.leftWidth),
      rightWidth: clampWidth(value.rightWidth),
    }
  } catch {
    return DEFAULT_PREFS
  }
}

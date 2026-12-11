/**
 * The Screen Recorder editor's keyboard shortcuts: every action with its default key, rebinding with conflict
 * checks, and the choices remembered in this browser (localStorage; nothing is sent anywhere).
 *
 * Ported from OpenScreen's src/lib/shortcuts.ts (MIT, Copyright (c) 2025 Siddharth Vaddem and 2025-2026 OpenScreen
 * contributors; see NOTICE.md): the binding shape, `bindingsEqual`, `findConflict`, `formatBinding`,
 * `mergeWithDefaults` and the fixed-versus-configurable split, adapted to this editor's actions. Ctrl here means Ctrl
 * or ⌘, as the editor's undo always has.
 */

export const SHORTCUT_ACTIONS = [
  "playPause", "stepBack", "stepForward", "stepBackSecond", "stepForwardSecond", "goStart", "goEnd",
  "addZoom", "addCut", "addSpeed", "addText", "addArrow", "addClick", "trimStart", "trimEnd", "deleteSelected", "deselect",
  "undo", "redo", "timelineZoomIn", "timelineZoomOut", "timelineFit", "fullScreen", "openShortcuts",
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]

export type ShortcutBinding = {
  /** `KeyboardEvent.key`, lower case (" " for Space). */
  key: string
  /** Ctrl, or ⌘ on a Mac. */
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
}

export type ShortcutsConfig = Record<ShortcutAction, ShortcutBinding>

export const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  playPause: { key: " " },
  stepBack: { key: "arrowleft" },
  stepForward: { key: "arrowright" },
  stepBackSecond: { key: "arrowleft", shift: true },
  stepForwardSecond: { key: "arrowright", shift: true },
  goStart: { key: "home" },
  goEnd: { key: "end" },
  addZoom: { key: "z" },
  addCut: { key: "c" },
  addSpeed: { key: "s" },
  addText: { key: "t" },
  addArrow: { key: "a" },
  addClick: { key: "k" },
  trimStart: { key: "[" },
  trimEnd: { key: "]" },
  deleteSelected: { key: "delete" },
  deselect: { key: "escape" },
  undo: { key: "z", ctrl: true },
  redo: { key: "z", ctrl: true, shift: true },
  timelineZoomIn: { key: "=" },
  timelineZoomOut: { key: "-" },
  timelineFit: { key: "0" },
  fullScreen: { key: "f" },
  openShortcuts: { key: "?", shift: true },
}

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  playPause: "Play or pause",
  stepBack: "Back one frame",
  stepForward: "Forward one frame",
  stepBackSecond: "Back one second",
  stepForwardSecond: "Forward one second",
  goStart: "Go to the start",
  goEnd: "Go to the end",
  addZoom: "Add a zoom",
  addCut: "Add a cut",
  addSpeed: "Add a speed change",
  addText: "Add text",
  addArrow: "Add an arrow",
  addClick: "Add a click",
  trimStart: "Trim the start to the playhead",
  trimEnd: "Trim the end to the playhead",
  deleteSelected: "Delete the selected item",
  deselect: "Deselect",
  undo: "Undo",
  redo: "Redo",
  timelineZoomIn: "Zoom the timeline in",
  timelineZoomOut: "Zoom the timeline out",
  timelineFit: "Fit the timeline",
  fullScreen: "Full screen",
  openShortcuts: "Show keyboard shortcuts",
}

export const SHORTCUT_GROUPS: { title: string; actions: ShortcutAction[] }[] = [
  { title: "Playback", actions: ["playPause", "stepBack", "stepForward", "stepBackSecond", "stepForwardSecond", "goStart", "goEnd"] },
  { title: "Editing", actions: ["addZoom", "addCut", "addSpeed", "addText", "addArrow", "addClick", "trimStart", "trimEnd", "deleteSelected", "deselect", "undo", "redo"] },
  { title: "Timeline, view and help", actions: ["timelineZoomIn", "timelineZoomOut", "timelineFit", "fullScreen", "openShortcuts"] },
]

/** Keys that always work beside the configurable ones, and can't be given to another action. */
export const FIXED_SHORTCUTS: { label: string; action: ShortcutAction; bindings: ShortcutBinding[] }[] = [
  { label: "Delete the selected item (Backspace)", action: "deleteSelected", bindings: [{ key: "backspace" }] },
  { label: "Redo (Ctrl + Y)", action: "redo", bindings: [{ key: "y", ctrl: true }] },
  { label: "Zoom the timeline in (+)", action: "timelineZoomIn", bindings: [{ key: "+", shift: true }, { key: "+" }] },
  { label: "Zoom the timeline out (_)", action: "timelineZoomOut", bindings: [{ key: "_", shift: true }] },
]

/** Keys that can't be bound: they move focus, or leave the rebinding prompt. */
const RESERVED = new Set(["tab", "escape", "shift", "control", "alt", "meta", "capslock", "contextmenu", "os"])

export function bindingsEqual(a: ShortcutBinding, b: ShortcutBinding) {
  return a.key.toLowerCase() === b.key.toLowerCase() && !!a.ctrl === !!b.ctrl && !!a.shift === !!b.shift && !!a.alt === !!b.alt
}

export type ShortcutConflict = { type: "configurable"; action: ShortcutAction } | { type: "fixed"; label: string }

/** What already uses `binding`, other than `forAction`. */
export function findConflict(binding: ShortcutBinding, forAction: ShortcutAction, config: ShortcutsConfig): ShortcutConflict | null {
  for (const fixed of FIXED_SHORTCUTS) if (fixed.action !== forAction && fixed.bindings.some((item) => bindingsEqual(item, binding))) return { type: "fixed", label: fixed.label }
  for (const action of SHORTCUT_ACTIONS) if (action !== forAction && bindingsEqual(config[action], binding)) return { type: "configurable", action }
  return null
}

/** The binding a key press makes, or null for a lone modifier or a reserved key. */
export function bindingFromEvent(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): ShortcutBinding | null {
  const key = event.key.toLowerCase()
  if (!key || key === "dead" || key === "unidentified" || RESERVED.has(key)) return null
  const binding: ShortcutBinding = { key }
  if (event.ctrlKey || event.metaKey) binding.ctrl = true
  if (event.shiftKey) binding.shift = true
  if (event.altKey) binding.alt = true
  return binding
}

export function matchesBinding(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, binding: ShortcutBinding) {
  return event.key.toLowerCase() === binding.key.toLowerCase() && (event.ctrlKey || event.metaKey) === !!binding.ctrl && event.shiftKey === !!binding.shift && event.altKey === !!binding.alt
}

/** The action a key press triggers, if any: configurable bindings first, then the fixed extras. */
export function actionFor(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, config: ShortcutsConfig, among: readonly ShortcutAction[] = SHORTCUT_ACTIONS): ShortcutAction | null {
  for (const action of among) if (matchesBinding(event, config[action])) return action
  for (const fixed of FIXED_SHORTCUTS) if (among.includes(fixed.action) && fixed.bindings.some((binding) => matchesBinding(event, binding))) return fixed.action
  return null
}

const KEY_LABELS: Record<string, string> = {
  " ": "Space", delete: "Delete", backspace: "Backspace", escape: "Esc", enter: "Enter", home: "Home", end: "End",
  arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", pageup: "Page Up", pagedown: "Page Down",
}

export function formatBinding(binding: ShortcutBinding) {
  const parts: string[] = []
  if (binding.ctrl) parts.push("Ctrl")
  if (binding.alt) parts.push("Alt")
  // A shifted symbol already says Shift ("?" is Shift + /); letters and named keys don't.
  if (binding.shift && (binding.key.length > 1 || /[a-z0-9]/.test(binding.key))) parts.push("Shift")
  parts.push(KEY_LABELS[binding.key] ?? (binding.key.length === 1 ? binding.key.toUpperCase() : binding.key[0].toUpperCase() + binding.key.slice(1)))
  return parts.join(" + ")
}

/** `aria-keyshortcuts` for a binding. */
export function ariaShortcut(binding: ShortcutBinding) {
  const parts: string[] = []
  if (binding.ctrl) parts.push("Control")
  if (binding.alt) parts.push("Alt")
  if (binding.shift) parts.push("Shift")
  const key = binding.key === " " ? "Space" : binding.key.length === 1 ? binding.key.toUpperCase() : KEY_LABELS[binding.key]?.replace(/[←→↑↓]/, (arrow) => ({ "←": "ArrowLeft", "→": "ArrowRight", "↑": "ArrowUp", "↓": "ArrowDown" })[arrow]!) ?? binding.key
  parts.push(key)
  return parts.join("+")
}

const isBinding = (value: unknown): value is ShortcutBinding =>
  typeof value === "object" && value !== null && typeof (value as ShortcutBinding).key === "string" && (value as ShortcutBinding).key.length > 0 && (value as ShortcutBinding).key.length <= 20

/** Saved choices over the defaults; anything damaged is ignored. */
export function mergeWithDefaults(partial: unknown): ShortcutsConfig {
  const merged = { ...DEFAULT_SHORTCUTS }
  if (typeof partial !== "object" || partial === null) return merged
  for (const action of SHORTCUT_ACTIONS) {
    const value = (partial as Record<string, unknown>)[action]
    if (isBinding(value)) merged[action] = { key: value.key.toLowerCase(), ...(value.ctrl ? { ctrl: true } : {}), ...(value.shift ? { shift: true } : {}), ...(value.alt ? { alt: true } : {}) }
  }
  return merged
}

/** Only what differs from the defaults is saved, so a new default reaches everyone who hasn't changed that key. */
export function changedFromDefaults(config: ShortcutsConfig): Partial<ShortcutsConfig> {
  return Object.fromEntries(SHORTCUT_ACTIONS.filter((action) => !bindingsEqual(config[action], DEFAULT_SHORTCUTS[action])).map((action) => [action, config[action]]))
}

/* ------------------------------------------------------------- the store */

export const SHORTCUTS_STORAGE_KEY = "hell-yeah-screen-recorder-shortcuts"
const listeners = new Set<() => void>()
let current: ShortcutsConfig | null = null

function read(): ShortcutsConfig {
  try {
    const raw = window.localStorage.getItem(SHORTCUTS_STORAGE_KEY)
    return mergeWithDefaults(raw ? JSON.parse(raw) : null)
  } catch {
    return DEFAULT_SHORTCUTS
  }
}

export function getShortcuts(): ShortcutsConfig {
  if (typeof window === "undefined") return DEFAULT_SHORTCUTS
  return (current ??= read())
}

export function setShortcuts(config: ShortcutsConfig) {
  current = config
  try {
    const changed = changedFromDefaults(config)
    if (Object.keys(changed).length) window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(changed))
    else window.localStorage.removeItem(SHORTCUTS_STORAGE_KEY)
  } catch {
    // Storage is off: the change lasts until the page is closed.
  }
  for (const listener of listeners) listener()
}

export function subscribeToShortcuts(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SHORTCUTS_STORAGE_KEY) return
    current = null
    listener()
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

"use client"

import * as React from "react"
import { ArrowLeftRight, Maximize2, Minimize2, PanelLeft, PanelRight, PanelsTopLeft, RotateCcw } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"

import { DEFAULT_PREFS, PANEL_MAX, PANEL_MIN, parsePanelPrefs, STORAGE_PREFIX, type PanelPrefs } from "./panel-prefs"

/**
 * How an editor's frame is laid out: which side panels show, whether they swap sides, their widths, and full screen.
 * Panel choices are kept per editor in this browser (localStorage); full screen is one switch for the whole page.
 */

const prefsCache = new Map<string, PanelPrefs>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

function readPrefs(id: string): PanelPrefs {
  let prefs = prefsCache.get(id)
  if (!prefs) {
    let raw: string | null = null
    try { raw = window.localStorage.getItem(STORAGE_PREFIX + id) } catch { /* storage blocked: defaults */ }
    prefs = parsePanelPrefs(raw)
    prefsCache.set(id, prefs)
  }
  return prefs
}

function writePrefs(id: string, prefs: PanelPrefs) {
  prefsCache.set(id, prefs)
  try { window.localStorage.setItem(STORAGE_PREFIX + id, JSON.stringify(prefs)) } catch { /* storage blocked: this visit only */ }
  emit()
}

export function usePanelPrefs(id: string) {
  const prefs = React.useSyncExternalStore(subscribe, () => readPrefs(id), () => DEFAULT_PREFS)
  const update = React.useCallback((patch: Partial<PanelPrefs>) => writePrefs(id, { ...readPrefs(id), ...patch }), [id])
  return [prefs, update] as const
}

// Full screen: the editor covers the page (and the screen, where the browser allows it).
let fullscreen = false
let askedBrowser = false
let mounted = 0

function applyFullscreen(on: boolean) {
  if (fullscreen === on) return
  fullscreen = on
  const root = document.documentElement
  if (on) {
    root.dataset.studioFullscreen = ""
    askedBrowser = false
    if (!document.fullscreenElement && root.requestFullscreen) {
      askedBrowser = true
      root.requestFullscreen({ navigationUI: "hide" }).catch(() => { askedBrowser = false })
    }
  } else {
    delete root.dataset.studioFullscreen
    if (askedBrowser && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    askedBrowser = false
  }
  emit()
}

export function setEditorFullscreen(on: boolean) { applyFullscreen(on) }
export function toggleEditorFullscreen() { applyFullscreen(!fullscreen) }

export function useEditorFullscreen() {
  const on = React.useSyncExternalStore(subscribe, () => fullscreen, () => false)
  React.useEffect(() => {
    mounted++
    // Leaving the browser's full screen (Esc) leaves the editor's too.
    const onChange = () => { if (!document.fullscreenElement && askedBrowser) { askedBrowser = false; applyFullscreen(false) } }
    document.addEventListener("fullscreenchange", onChange)
    return () => {
      document.removeEventListener("fullscreenchange", onChange)
      mounted--
      // A frame that swaps for another (recording, then editing) keeps full screen; leaving the editor ends it.
      window.setTimeout(() => { if (mounted === 0) applyFullscreen(false) }, 0)
    }
  }, [])
  return on
}

/** True while typing, where letter keys belong to the field. */
function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

/** F toggles full screen, unless the editor handles its own keys. */
export function useFullscreenKey(enabled: boolean) {
  React.useEffect(() => {
    if (!enabled) return
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.key.toLowerCase() !== "f" || typing(event.target)) return
      if (document.querySelector("[role=dialog][aria-modal=true], [role=alertdialog]")) return
      event.preventDefault()
      toggleEditorFullscreen()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [enabled])
}

export type EditorLayout = {
  fullscreen: boolean
  /** The full-screen key as the button's tooltip shows it. */
  fullscreenShortcut: string
  prefs: PanelPrefs
  update: (patch: Partial<PanelPrefs>) => void
  hasLeft: boolean
  hasRight: boolean
  leftLabel: string
  rightLabel: string
}

export const EditorLayoutContext = React.createContext<EditorLayout | null>(null)

/** The top bar's layout controls: a Panels menu (side by side only) and the full-screen button. */
export function LayoutControls({ buttonClassName }: { buttonClassName: string }) {
  const layout = React.useContext(EditorLayoutContext)
  if (!layout) return null
  const { fullscreen: on, fullscreenShortcut: key, prefs, update, hasLeft, hasRight, leftLabel, rightLabel } = layout
  const panels = hasLeft || hasRight
  const sized = prefs.leftWidth !== undefined || prefs.rightWidth !== undefined
  const item = "min-h-9 text-[12px]"
  return (
    <span className="flex items-center gap-0.5" role="group" aria-label="Layout">
      {panels && (
        // Not modal: the editor stays live behind it, so each change shows as it's made.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button type="button" className={cn(buttonClassName, "hidden @4xl:inline-flex")} aria-label="Panels" title="Panels: show, hide, swap or resize" data-testid="panels-menu">
              <PanelsTopLeft className="size-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="z-[80] w-60 rounded-xl p-1.5">
            <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Panels</DropdownMenuLabel>
            {hasLeft && (
              <DropdownMenuCheckboxItem className={item} checked={!prefs.hideLeft} onCheckedChange={(checked) => update({ hideLeft: !checked })} onSelect={(event) => event.preventDefault()}>
                <PanelLeft className={cn("size-3.5 text-muted-foreground", prefs.swap && "-scale-x-100")} aria-hidden="true" />
                <span className="truncate">{leftLabel}</span>
              </DropdownMenuCheckboxItem>
            )}
            {hasRight && (
              <DropdownMenuCheckboxItem className={item} checked={!prefs.hideRight} onCheckedChange={(checked) => update({ hideRight: !checked })} onSelect={(event) => event.preventDefault()}>
                <PanelRight className={cn("size-3.5 text-muted-foreground", prefs.swap && "-scale-x-100")} aria-hidden="true" />
                <span className="truncate">{rightLabel}</span>
              </DropdownMenuCheckboxItem>
            )}
            {hasLeft && hasRight && (
              <DropdownMenuCheckboxItem className={item} checked={prefs.swap} onCheckedChange={(swap) => update({ swap })} onSelect={(event) => event.preventDefault()}>
                <ArrowLeftRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Swap sides
              </DropdownMenuCheckboxItem>
            )}
            <DropdownMenuItem className={cn(item, "pl-8")} disabled={!sized && !prefs.swap && !prefs.hideLeft && !prefs.hideRight}
              onSelect={() => update({ swap: false, hideLeft: false, hideRight: false, leftWidth: undefined, rightWidth: undefined })}>
              <RotateCcw className="size-3.5 text-muted-foreground" aria-hidden="true" />
              Reset layout
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">Drag a panel’s inner edge to resize it; double-click the edge to reset.</p>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <button type="button" className={buttonClassName} onClick={toggleEditorFullscreen} aria-pressed={on}
        aria-label={on ? "Exit full screen" : "Full screen"} title={`${on ? "Exit full screen" : "Full screen"} (${key})`} data-testid="fullscreen">
        {on ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
      </button>
    </span>
  )
}

/** The draggable inner edge of a side panel; arrow keys resize too, Home or a double-click resets. */
export function PanelResizer({ label, edge, width, onPreview, onCommit }: {
  label: string
  /** Which edge of its panel the handle sits on (the one facing the canvas). */
  edge: "left" | "right"
  width: number | undefined
  /** While dragging: the width to show, without saving it. */
  onPreview: (width: number) => void
  onCommit: (width: number | undefined) => void
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const drag = React.useRef<{ x: number; start: number; last: number } | null>(null)
  // The panel's width as drawn, for screen readers while it follows the editor's width.
  const [measured, setMeasured] = React.useState<number>(PANEL_MIN)
  React.useEffect(() => {
    const panel = ref.current?.parentElement
    if (!panel || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setMeasured(Math.round(panel.getBoundingClientRect().width)))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])
  const current = () => width ?? ref.current?.parentElement?.getBoundingClientRect().width ?? PANEL_MIN
  const sign = edge === "right" ? 1 : -1
  const clamp = (value: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, value)))
  return (
    <div ref={ref} role="separator" aria-orientation="vertical" aria-label={`Resize ${label}`} tabIndex={0}
      aria-valuemin={PANEL_MIN} aria-valuemax={PANEL_MAX} aria-valuenow={width ?? measured}
      title="Drag to resize, double-click to reset"
      className={cn(
        "group/resizer absolute inset-y-0 z-20 hidden w-3 cursor-col-resize touch-none outline-none @4xl:block",
        edge === "right" ? "-right-1.5" : "-left-1.5",
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const start = current()
        drag.current = { x: event.clientX, start, last: start }
        document.documentElement.style.cursor = "col-resize"
      }}
      onPointerMove={(event) => {
        if (!drag.current) return
        const next = clamp(drag.current.start + (event.clientX - drag.current.x) * sign)
        if (next === drag.current.last) return
        drag.current.last = next
        onPreview(next)
      }}
      onPointerUp={() => {
        if (!drag.current) return
        const { last, start } = drag.current
        drag.current = null
        document.documentElement.style.cursor = ""
        if (last !== start) onCommit(last)
      }}
      onPointerCancel={() => { drag.current = null; document.documentElement.style.cursor = "" }}
      onDoubleClick={() => onCommit(undefined)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 16
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          onCommit(clamp(current() + (event.key === "ArrowRight" ? step : -step) * sign))
        } else if (event.key === "Home") {
          event.preventDefault()
          onCommit(undefined)
        }
      }}>
      <span className={cn(
        "absolute inset-y-0 w-0.5 bg-transparent transition-colors group-hover/resizer:bg-foreground/25 group-focus-visible/resizer:bg-ring group-active/resizer:bg-foreground/40",
        edge === "right" ? "right-1.5" : "left-1.5",
      )} aria-hidden="true" />
    </div>
  )
}

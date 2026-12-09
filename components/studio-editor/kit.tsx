"use client"

// Derived from Screenshot Studio (https://github.com/opennookorg/screenshot-studio), Copyright 2025 Kartik Labhshetwar,
// Apache License 2.0. Modified: rewritten in this app's components and tokens. See NOTICE.md.

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

import { EditorLayoutContext, LayoutControls, PanelResizer, useEditorFullscreen, useFullscreenKey, usePanelPrefs, type EditorLayout } from "./layout"

/**
 * The full-screen editor frame HellYeah's Screenshot Studio and Product Studio share, after the editor of the separate
 * Screenshot Studio project (opennookorg)
 * (Apache-2.0, see NOTICE.md): one top bar, a left panel of icon tabs and folding sections, the canvas on its own
 * framed card in the middle, and a right panel. Sizes follow the house scale: 13/12/11 px text on a 4 px grid,
 * controls 32 px tall side by side and 44 px while the editor is stacked (`@4xl` is the editor's own width, so the
 * frame must sit inside an `@container`, which EditorFrame provides).
 */

type IconType = React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>

const PANEL_COLUMNS = {
  both: "@2xl:grid-cols-2 @4xl:grid-cols-[var(--ed-start,248px)_minmax(0,1fr)_var(--ed-end,264px)] @6xl:grid-cols-[var(--ed-start,272px)_minmax(0,1fr)_var(--ed-end,288px)] @7xl:grid-cols-[var(--ed-start,304px)_minmax(0,1fr)_var(--ed-end,320px)]",
  // Both panels exist but one is hidden side by side: stacked still shows both, two across on a tablet.
  bothStart: "@2xl:grid-cols-2 @4xl:grid-cols-[var(--ed-start,264px)_minmax(0,1fr)] @6xl:grid-cols-[var(--ed-start,288px)_minmax(0,1fr)] @7xl:grid-cols-[var(--ed-start,320px)_minmax(0,1fr)]",
  bothEnd: "@2xl:grid-cols-2 @4xl:grid-cols-[minmax(0,1fr)_var(--ed-end,280px)] @6xl:grid-cols-[minmax(0,1fr)_var(--ed-end,304px)] @7xl:grid-cols-[minmax(0,1fr)_var(--ed-end,320px)]",
  bothNone: "@2xl:grid-cols-2 @4xl:grid-cols-1",
  start: "@4xl:grid-cols-[var(--ed-start,264px)_minmax(0,1fr)] @6xl:grid-cols-[var(--ed-start,288px)_minmax(0,1fr)] @7xl:grid-cols-[var(--ed-start,320px)_minmax(0,1fr)]",
  end: "@4xl:grid-cols-[minmax(0,1fr)_var(--ed-end,280px)] @6xl:grid-cols-[minmax(0,1fr)_var(--ed-end,304px)] @7xl:grid-cols-[minmax(0,1fr)_var(--ed-end,320px)]",
  none: "@4xl:grid-cols-1",
}

/**
 * The whole editor: top bar, left panel, canvas, right panel. Stacked below @4xl: canvas first, then the panels.
 * Side by side, a person can hide either panel, swap their sides and drag their inner edges (remembered per editor in
 * this browser as `layoutId`), and the whole frame can go full screen (F, or the top bar's button).
 */
export function EditorFrame({ topBar, left, right, children, below, className, testId, layoutId, leftLabel = "Left panel", rightLabel = "Right panel", fullscreenKey = true, fullscreenShortcut = "F", fill = false }: {
  topBar: React.ReactNode
  left?: React.ReactNode
  right?: React.ReactNode
  /** The canvas area (use CanvasArea). */
  children: React.ReactNode
  /** Full-width content under the three columns, such as a timeline. */
  below?: React.ReactNode
  className?: string
  testId?: string
  /** Names the remembered panel layout; editors that share one share their layout. */
  layoutId?: string
  /** The panels' names in the Panels menu and on their resize handles. */
  leftLabel?: string
  rightLabel?: string
  /** F toggles full screen; off for an editor whose own shortcuts handle it. */
  fullscreenKey?: boolean
  /** The full-screen key as the button's tooltip shows it. */
  fullscreenShortcut?: string
  /** The content fills the frame's height at every width (a node canvas), instead of stacking into a page that scrolls. */
  fill?: boolean
}) {
  const [prefs, update] = usePanelPrefs(layoutId ?? testId ?? "editor")
  const fullscreen = useEditorFullscreen()
  useFullscreenKey(fullscreenKey)
  const grid = React.useRef<HTMLDivElement>(null)

  const hasLeft = Boolean(left)
  const hasRight = Boolean(right)
  const swap = hasLeft && hasRight && prefs.swap
  const showLeft = hasLeft && !prefs.hideLeft
  const showRight = hasRight && !prefs.hideRight
  // Which panel sits at each end side by side.
  const showStart = swap ? showRight : showLeft
  const showEnd = swap ? showLeft : showRight
  const columns = hasLeft && hasRight
    ? PANEL_COLUMNS[showStart && showEnd ? "both" : showStart ? "bothStart" : showEnd ? "bothEnd" : "bothNone"]
    : PANEL_COLUMNS[showStart ? "start" : showEnd ? "end" : "none"]
  const startWidth = swap ? prefs.rightWidth : prefs.leftWidth
  const endWidth = swap ? prefs.leftWidth : prefs.rightWidth
  const style = {
    ...(startWidth !== undefined && { "--ed-start": `${startWidth}px` }),
    ...(endWidth !== undefined && { "--ed-end": `${endWidth}px` }),
  } as React.CSSProperties

  const layout = React.useMemo<EditorLayout>(() => ({ fullscreen, fullscreenShortcut, prefs, update, hasLeft, hasRight, leftLabel, rightLabel }), [fullscreen, fullscreenShortcut, prefs, update, hasLeft, hasRight, leftLabel, rightLabel])

  const panel = (side: "left" | "right", content: React.ReactNode, shown: boolean) => {
    const atStart = (side === "left") !== swap
    const key = side === "left" ? "leftWidth" : "rightWidth"
    const cssVar = atStart ? "--ed-start" : "--ed-end"
    return (
      <div data-panel={side} className={cn(
        "relative min-h-0 border-t border-border @4xl:border-t-0",
        side === "left" ? "order-2" : "order-3",
        side === "right" && hasLeft && "@2xl:border-l",
        atStart ? "@4xl:order-1 @4xl:border-r @4xl:border-l-0" : "@4xl:order-3 @4xl:border-l @4xl:border-r-0",
        !shown && "@4xl:hidden",
      )}>
        {content}
        <PanelResizer label={side === "left" ? leftLabel : rightLabel} edge={atStart ? "right" : "left"} width={prefs[key]}
          onPreview={(width) => grid.current?.style.setProperty(cssVar, `${width}px`)}
          onCommit={(width) => { grid.current?.style.removeProperty(cssVar); update({ [key]: width }) }} />
      </div>
    )
  }

  return (
    <EditorLayoutContext.Provider value={layout}>
      {/* Stacked, the frame scrolls as one page (canvas, then the panels at their full height); side by side, each
          panel scrolls on its own. Full screen, it covers the page above the shell's rail and corner buttons. */}
      <div className={cn("@container flex h-full min-h-0 flex-col overflow-x-hidden bg-background", fill ? "overflow-y-hidden" : "overflow-y-auto @4xl:overflow-hidden", className, fullscreen && "fixed inset-0 z-40 h-auto")}
        data-testid={testId} data-fullscreen={fullscreen || undefined}>
        <div className={cn("flex flex-col", fill ? "min-h-0 flex-1 overflow-hidden" : "@4xl:min-h-0 @4xl:flex-1 @4xl:overflow-hidden")}>
          {topBar}
          <div ref={grid} className={cn("grid min-h-0 grid-cols-1", fill ? "flex-1" : "@4xl:flex-1", columns)} style={style}>
            {left && panel("left", left, showLeft)}
            <div className={cn("order-1 flex min-h-0 min-w-0 flex-col @4xl:order-2", hasLeft && hasRight && "@2xl:col-span-2 @4xl:col-span-1")}>{children}</div>
            {right && panel("right", right, showRight)}
          </div>
          {below}
        </div>
      </div>
    </EditorLayoutContext.Provider>
  )
}

/** The one-row top bar: title and start actions on the left, the main actions centred, then end actions. The shell's
 * corner buttons (star, theme) float over the top-right once the sidebar docks (1100 px), so the end group leaves room
 * for them from there (not in full screen, which covers them); narrower, the shell pushes the page below them. Inside an
 * EditorFrame the end group starts with the layout controls: Panels and Full screen. */
export function EditorTopBar({ icon: Icon, title, titleSlot, subtitle, start, center, end }: {
  icon?: IconType
  title: string
  /** Shown in place of the title, such as a field to rename the document; the title stays as the page's heading for screen readers. */
  titleSlot?: React.ReactNode
  subtitle?: React.ReactNode
  start?: React.ReactNode
  center?: React.ReactNode
  end?: React.ReactNode
}) {
  const layout = React.useContext(EditorLayoutContext)
  return (
    // Stacked: the title, start and end actions share the first row and the centre actions get a row of their own.
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-2 @4xl:flex-nowrap @4xl:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 @4xl:flex-none">
        {Icon && (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-foreground/[0.04] shadow-sm" aria-hidden="true">
            <Icon className="size-4" aria-hidden="true" />
          </span>
        )}
        <div className="flex min-w-0 flex-col">
          {titleSlot ? <><h1 className="sr-only">{title}</h1>{titleSlot}</> : <h1 className="truncate text-[13px] leading-4 font-semibold tracking-tight">{title}</h1>}
          {subtitle && <span className="truncate text-[11px] leading-4 text-muted-foreground">{subtitle}</span>}
        </div>
        {start && <><span className="mx-1 hidden h-5 w-px shrink-0 bg-border @md:block" aria-hidden="true" /><div className="flex shrink-0 items-center gap-0.5">{start}</div></>}
      </div>
      <div className="order-last flex min-w-0 basis-full items-center justify-center gap-1 @4xl:order-none @4xl:flex-1 @4xl:basis-auto">{center}</div>
      <div className={cn("flex shrink-0 items-center gap-1", !layout?.fullscreen && "dock:mr-[104px]")}>
        <LayoutControls buttonClassName={barButton("ghost")} />
        {end}
      </div>
    </header>
  )
}

/** A thin vertical divider for the top bar. */
export function BarDivider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden="true" />
}

/** Top-bar buttons. `primary` is the one solid action (Export or Save). */
export function barButton(variant: "ghost" | "outline" | "primary" = "ghost") {
  return cn(
    "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium whitespace-nowrap outline-none transition-[background-color,color,transform] focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 @4xl:h-8 @4xl:min-w-8",
    variant === "ghost" && "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground aria-expanded:bg-foreground/[0.06] aria-expanded:text-foreground aria-pressed:bg-foreground/[0.06] aria-pressed:text-foreground",
    variant === "outline" && "border border-border bg-foreground/[0.03] text-foreground hover:bg-foreground/[0.07]",
    variant === "primary" && "bg-foreground text-background shadow-sm hover:bg-foreground/90",
  )
}

/** A scrolling panel column. */
export function Panel({ label, header, children, className }: { label: string; header?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <aside aria-label={label} className={cn("flex h-full min-h-0 flex-col bg-card/40 dark:bg-card/25", className)}>
      {header && <div className="shrink-0 space-y-2.5 border-b border-border/70 p-3">{header}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">{children}</div>
    </aside>
  )
}

/** The house segmented control: a sunken track and a raised thumb on the chosen option. Every fixed choice in the
 * studio editors uses these two, so a choice looks the same wherever it sits. */
export const segmentedTrack = "grid gap-0.5 rounded-[10px] bg-foreground/[0.045] p-[3px] ring-1 ring-inset ring-border/60"
export function segmentedItem(selected: boolean) {
  return cn(
    "rounded-[7px] transition-[background-color,color,box-shadow] duration-150",
    selected
      ? "bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_var(--border)] dark:bg-foreground/[0.11] dark:shadow-[0_1px_2px_rgb(0_0_0/0.4),inset_0_1px_0_rgb(255_255_255/0.06)]"
      : "text-muted-foreground hover:text-foreground",
  )
}

/**
 * A segmented control of tabs with icons, the way Screenshot Studio's panels switch (Image · Browser · Device,
 * Design · BG · Layers, 3D · Motion). Arrow keys move between tabs. Pass `panelId` to wire it to a tab panel, or
 * `role="radiogroup"` semantics by leaving it out (then it is a mode switch, not tabs).
 */
export function PanelTabs<T extends string>({ label, value, tabs, onChange, idBase, panelId, size = "md" }: {
  label: string
  value: T
  tabs: readonly { value: T; label: string; icon?: IconType; disabled?: boolean }[]
  onChange: (value: T) => void
  idBase: string
  panelId?: string
  size?: "md" | "sm"
}) {
  const enabled = tabs.filter((tab) => !tab.disabled)
  const move = (event: React.KeyboardEvent, current: T) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
    event.preventDefault()
    const index = enabled.findIndex((tab) => tab.value === current)
    const next = enabled[(index + (event.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length]
    onChange(next.value)
    document.getElementById(`${idBase}-tab-${next.value}`)?.focus()
  }
  const tabsMode = Boolean(panelId)
  // Two looks, so a panel reads top-down: its pages are quiet pills, a choice inside a page is a segmented control.
  // With no tab selected (a mode switch showing none of its modes), the first one keeps the group reachable by Tab.
  const focusable = tabs.some((tab) => tab.value === value) ? value : enabled[0]?.value
  return (
    <div role={tabsMode ? "tablist" : "radiogroup"} aria-label={label}
      className={tabsMode ? "grid gap-1" : segmentedTrack}
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map((tab) => {
        const selected = value === tab.value
        const Icon = tab.icon
        return (
          <button key={tab.value} id={`${idBase}-tab-${tab.value}`} type="button"
            role={tabsMode ? "tab" : "radio"}
            aria-selected={tabsMode ? selected : undefined}
            aria-checked={tabsMode ? undefined : selected}
            aria-controls={tabsMode ? panelId : undefined}
            tabIndex={tab.value === focusable ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.value)} onKeyDown={(event) => move(event, tab.value)}
            className={cn(
              "flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 font-medium whitespace-nowrap outline-none transition-[background-color,color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35",
              size === "md" ? "h-11 text-[12px] @4xl:h-8" : "h-11 text-[11px] @4xl:h-7",
              tabsMode
                ? selected ? "bg-foreground/[0.08] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
                : segmentedItem(selected),
            )}>
            {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
            <span className="truncate">{tab.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Which sections are folded, kept while panels re-render or switch tabs. */
const folded = new Map<string, boolean>()

/** A folding group of settings under a short title with a quiet chevron (after Screenshot Studio's panels). */
export function PanelSection({ id, title, children, action, defaultOpen = true, className }: {
  id: string
  title: string
  children: React.ReactNode
  action?: React.ReactNode
  defaultOpen?: boolean
  className?: string
}) {
  const [open, setOpen] = React.useState(() => !(folded.get(id) ?? !defaultOpen))
  const body = React.useId()
  return (
    <section className={cn("min-w-0 border-b border-border/50 px-4 py-3 last:border-b-0", className)} data-section={id}>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="min-w-0">
          <button type="button" aria-expanded={open} aria-controls={body} onClick={() => { folded.set(id, open); setOpen(!open) }}
            className="group/section -mx-1 flex h-11 min-w-0 items-center gap-1.5 rounded-md px-1 text-[12px] font-semibold tracking-[-0.005em] text-foreground/90 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8">
            <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform group-hover/section:text-foreground", !open && "-rotate-90")} aria-hidden="true" />
            <span className="truncate">{title}</span>
          </button>
        </h3>
        {action}
      </div>
      {open && <div id={body} className="space-y-3.5 pt-1.5 pb-1.5">{children}</div>}
    </section>
  )
}

/** A grid of visual preset tiles (styles, frames, layouts). */
export function PresetGrid({ label, columns = 3, children, className }: { label: string; columns?: 2 | 3 | 4; children: React.ReactNode; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-2", columns === 2 ? "grid-cols-2" : columns === 4 ? "grid-cols-4" : "grid-cols-3", className)}>
      {children}
    </div>
  )
}

/** One preset: a picture of the result with its name under it. Selected tiles get a bright ring. */
export function PresetTile({ label, selected, onSelect, children, aspect = "square", disabled, testId, title }: {
  label: string
  selected: boolean
  onSelect: () => void
  /** The preview drawn inside the tile. */
  children: React.ReactNode
  aspect?: "square" | "wide" | "tall"
  disabled?: boolean
  testId?: string
  title?: string
}) {
  return (
    // The label is printed under the tile, so a tooltip only repeats it; it's kept for an explicit hint, or a name long enough to be cut off.
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect} disabled={disabled} data-testid={testId} title={title ?? (label.length > 14 ? label : undefined)}
      className="group flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40">
      <span className={cn(
        "relative flex w-full items-center justify-center overflow-hidden rounded-[10px] border bg-foreground/[0.035] transition-[border-color,box-shadow,transform] duration-150 group-active:scale-[0.97]",
        aspect === "square" ? "aspect-square" : aspect === "wide" ? "aspect-[16/10]" : "aspect-[3/4]",
        selected ? "border-transparent shadow-[0_0_0_2px_var(--background),0_0_0_3.5px_var(--foreground)]" : "border-border/70 group-hover:border-foreground/25 group-hover:shadow-sm",
      )} aria-hidden="true">
        {children}
      </span>
      <span className={cn("w-full truncate text-center text-[11px] leading-4", selected ? "font-medium text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{label}</span>
    </button>
  )
}

/** A labelled slider row: name and value on one line, the track under it (Radius 10, Scale 1.0). */
export function SliderField({ label, name, value, min, max, step = 1, format = String, onChange, onCommit, disabled }: {
  label: string
  name?: string
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  onChange: (value: number) => void
  onCommit?: (value: number) => void
  disabled?: boolean
}) {
  const id = React.useId()
  const percent = max === min ? 0 : ((value - min) / (max - min)) * 100
  return (
    <div className={cn("space-y-1.5", disabled && "opacity-50")}>
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <label htmlFor={id} className="text-foreground/80">{label}</label>
        <span className="text-muted-foreground tabular-nums">{format(value)}</span>
      </div>
      <input id={id} name={name} type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={(event) => onCommit?.(Number((event.target as HTMLInputElement).value))}
        onKeyUp={(event) => onCommit?.(Number((event.target as HTMLInputElement).value))}
        style={{ "--fill": `${percent}%` } as React.CSSProperties}
        className="studio-range block h-11 w-full cursor-pointer appearance-none bg-transparent outline-none @4xl:h-5" />
    </div>
  )
}

/** The canvas column: the stage on a dotted workspace card (a design tool's artboard), with an optional pill above it and a floating dock under it. */
export function CanvasArea({ children, pill, footer, className, cardClassName, label = "Canvas" }: {
  children: React.ReactNode
  pill?: React.ReactNode
  footer?: React.ReactNode
  className?: string
  cardClassName?: string
  label?: string
}) {
  return (
    <section aria-label={label} className={cn("flex min-h-[260px] min-w-0 flex-1 flex-col gap-3 bg-muted/25 p-3 dark:bg-black/25 @4xl:p-5", className)}>
      {pill && <div className="flex shrink-0 justify-center">{pill}</div>}
      <div className={cn("studio-canvas relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-2xl border border-border/60 shadow-[inset_0_1px_0_rgb(255_255_255/0.03),0_1px_2px_rgb(0_0_0/0.04)]", cardClassName)}>
        {children}
      </div>
      {footer && <div className="flex shrink-0 justify-center">{footer}</div>}
    </section>
  )
}

/** The floating tool dock under the canvas (Text, Image, Arrow…): one rounded glass bar. */
export const canvasDock = "flex max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl border border-border/70 bg-popover/85 p-1 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.25),0_1px_2px_rgb(0_0_0/0.08)] backdrop-blur-md dark:shadow-[0_10px_30px_-10px_rgb(0_0_0/0.7),inset_0_1px_0_rgb(255_255_255/0.05)]"

/** The small rounded pill above the canvas ("Create App Store screenshots →"). */
export function CanvasPill({ icon: Icon, children, badge, onClick, href }: { icon?: IconType; children: React.ReactNode; badge?: string; onClick?: () => void; href?: string }) {
  const className = "group inline-flex h-11 items-center gap-2 rounded-full border border-border/70 bg-card/70 pr-2.5 pl-3 text-[12px] font-medium text-foreground/85 shadow-[0_1px_2px_rgb(0_0_0/0.06)] outline-none backdrop-blur transition-colors hover:border-foreground/20 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-9"
  const content = (
    <>
      {Icon && <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />}
      <span>{children}</span>
      {badge && <span className="rounded-full bg-foreground/[0.08] px-1.5 py-0.5 text-[10px] leading-3 font-semibold tracking-wide text-foreground/80 ring-1 ring-inset ring-foreground/10">{badge}</span>}
      <ChevronDown className="size-3.5 -rotate-90 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </>
  )
  return href ? <a href={href} className={className}>{content}</a> : <button type="button" onClick={onClick} className={className}>{content}</button>
}

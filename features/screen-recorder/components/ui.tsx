"use client"

import * as React from "react"

import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

import styles from "./screen-recorder.module.css"

/**
 * The inspector's building blocks. Settings are free rows grouped under sentence-case section labels, not cards; a
 * fixed choice is a row of equal buttons; sliders are for continuous amounts (after OpenScreen's editor rules).
 */

export function Section({ title, children, action, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className={cn("space-y-3 px-4 py-4", className)}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h3 id={id} className="truncate text-[13px] font-semibold tracking-tight text-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Which "More" disclosures are open, kept while the inspector switches tabs and selections. */
const opened = new Map<string, boolean>()

/** Progressive disclosure: the settings few people change, folded under a "More" row at the end of a section. */
export function More({ id, label = "More", children }: { id: string; label?: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(() => opened.get(id) ?? false)
  const panel = React.useId()
  return (
    <div className="-mt-1">
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => { opened.set(id, !open); setOpen(!open) }}
        className="-mx-1 flex h-11 items-center gap-1 rounded-md px-1 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7">
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} aria-hidden="true" />{label}
      </button>
      {open && <div id={panel} className="mt-2 space-y-3">{children}</div>}
    </div>
  )
}

export function Choice<T extends string | number>({ label, value, options, onChange, columns, hideLabel }: {
  label: string
  value: T | null
  options: { value: T; label: React.ReactNode; title?: string; disabled?: boolean }[]
  onChange: (value: T) => void
  columns?: number
  hideLabel?: boolean
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={cn("mb-1.5 text-[11px] text-muted-foreground", hideLabel && "sr-only")}>{label}</legend>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={value === option.value}
            title={option.title}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:h-8",
              value === option.value ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function SliderRow({ label, value, min, max, step = 1, format, onChange, onCommit }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  /** While dragging (shown, not an undo step). */
  onChange: (value: number) => void
  /** When the drag ends (one undo step). Defaults to onChange. */
  onCommit?: (value: number) => void
}) {
  const id = React.useId()
  const percent = ((value - min) / (max - min)) * 100
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
      <label htmlFor={id} className="text-[11px] text-muted-foreground">{label}</label>
      <span className="text-[11px] text-muted-foreground tabular-nums">{format ? format(value) : value}</span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={(event) => onCommit?.(Number(event.currentTarget.value))}
        onKeyUp={(event) => onCommit?.(Number(event.currentTarget.value))}
        className={cn(styles.slider, "col-span-2 h-11 w-full cursor-pointer appearance-none bg-transparent @4xl:h-5")}
        style={{ "--fill": `${Math.max(0, Math.min(100, percent))}%` } as React.CSSProperties}
      />
    </div>
  )
}

export function SwitchRow({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 @4xl:min-h-7">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition-colors", checked ? "bg-emerald-500" : "bg-foreground/15")}>
        <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-white shadow-sm transition-transform", checked ? "translate-x-[16px]" : "translate-x-[2px]")} />
      </span>
    </button>
  )
}

const SWATCHES = ["#ffffff", "#0b0d12", "#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899"]

export function ColorRow({ label, value, onChange, swatches = SWATCHES }: { label: string; value: string; onChange: (value: string) => void; swatches?: string[] }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[11px] text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((swatch) => (
          <button key={swatch} type="button" aria-label={swatch} aria-pressed={value.toLowerCase() === swatch} onClick={() => onChange(swatch)}
            className={cn("size-8 rounded-full border border-foreground/15 outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:size-6", value.toLowerCase() === swatch && "ring-2 ring-foreground/60 ring-offset-2 ring-offset-card")}
            style={{ background: swatch }} />
        ))}
        <label className="relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-foreground/30 text-[11px] text-muted-foreground @4xl:size-6" title="Pick a colour">
          <span aria-hidden="true">+</span>
          <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${label}: pick a colour`} />
        </label>
      </div>
    </fieldset>
  )
}

/**
 * A button that opens a menu below it (the toolbar's Add and More menus). Closes on Escape, a click outside or a
 * choice; ↑ and ↓ move between items, and the first item takes the focus when it opens.
 */
export function MenuButton({ label, icon, text, menuLabel, disabled, align = "start", className, testId, children }: {
  label: string
  icon: React.ReactNode
  text?: React.ReactNode
  menuLabel: string
  disabled?: boolean
  align?: "start" | "end"
  className?: string
  testId?: string
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus()
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); root.current?.querySelector<HTMLElement>("button")?.focus() }
    }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [open])
  const move = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <div ref={root} className={cn("relative", className)}>
      <button type="button" className={toolButton} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} disabled={disabled} onClick={() => setOpen((value) => !value)} data-testid={testId}>
        {icon}{text}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={menuLabel} onKeyDown={move}
          className={cn("absolute top-full z-40 mt-1 w-64 max-w-[calc(100vw-32px)] rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl", align === "end" ? "right-0" : "left-0")}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** One item in a MenuButton's menu: an icon, a label and an optional hint on the right. */
export function MenuItem({ icon, label, hint, onSelect, testId }: { icon: React.ReactNode; label: string; hint?: string; onSelect: () => void; testId?: string }) {
  return (
    <button type="button" role="menuitem" data-testid={testId}
      className="flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] @4xl:h-8"
      onClick={onSelect}>
      <span className="text-muted-foreground [&_svg]:size-3.5" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-[11px] text-muted-foreground">{hint}</span>}
    </button>
  )
}

export const MenuDivider = () => <div className="my-1 h-px bg-border" role="separator" />

/** Toolbar and small buttons: 44px touch targets while stacked, compact once the panels sit side by side. */
export const toolButton = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 @4xl:h-8 @4xl:min-w-8"

export const softButton = "flex h-11 items-center justify-center gap-1.5 rounded-lg bg-foreground/[0.05] px-3 text-[11px] font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:h-8"

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-foreground transition-[width] duration-200" style={{ width: `${percent}%` }} />
    </div>
  )
}

export function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/** "0:04.2" */
export function clock(seconds: number) {
  const safe = Math.max(0, seconds)
  const minutes = Math.floor(safe / 60)
  return `${minutes}:${(safe - minutes * 60).toFixed(1).padStart(4, "0")}`
}

"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { ChevronRight, X } from "lucide-react"

import { cn } from "@/lib/utils"

import styles from "./podcast-editor.module.css"

/**
 * The side panel's building blocks, in the Screen Recorder's house style: one 4 px spacing scale, 13 px section titles,
 * 12 px controls and body text, 11 px labels; controls are 44 px tall while the editor is stacked (phones, tablets)
 * and 32 px once the panels sit side by side. Settings few people change fold under a "More" row.
 */

/** A field's label: 11 px, sentence case. */
export const labelClass = "block text-[11px] text-muted-foreground"

export function Panel({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="space-y-3 border-b border-border/70 px-4 py-4 last:border-b-0">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h3 id={id} className="truncate text-[13px] font-semibold tracking-tight text-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Which "More" disclosures are open, kept while the panel switches tabs and selections. */
const opened = new Map<string, boolean>()

/** Progressive disclosure: the settings few people change, folded under a row at the end of a section. */
export function More({ id, label = "More", children }: { id: string; label?: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(() => opened.get(id) ?? false)
  const panel = React.useId()
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => { opened.set(id, !open); setOpen(!open) }}
        className="-mx-1 flex h-11 items-center gap-1 rounded-md px-1 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7">
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} aria-hidden="true" />{label}
      </button>
      {open && <div id={panel} className="mt-2 space-y-3">{children}</div>}
    </div>
  )
}

/** A fixed choice: a row of equal buttons (each one aria-pressed). */
export function Choice<T extends string>({ label, value, options, onChange, columns }: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean; title?: string }[]
  onChange: (value: T) => void
  columns?: number
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={cn(labelClass, "mb-1.5")}>{label}</legend>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            title={option.title}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center rounded-lg border px-1.5 text-[12px] font-medium tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:h-8",
              value === option.value ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
            )}
          >
            <span className="truncate">{option.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** A continuous amount: the label and value on one line, the slider under them, an optional hint below. */
export function Slider({ label, value, min, max, step = 1, suffix = "", hint, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  hint?: string
  onChange: (value: number) => void
}) {
  const id = React.useId()
  const percent = ((value - min) / (max - min)) * 100
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="truncate text-[11px] text-muted-foreground">{label}</label>
      <span className="text-[11px] text-foreground tabular-nums">{value}{suffix}</span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))}
        className={cn(styles.slider, "col-span-2 h-11 w-full cursor-pointer appearance-none bg-transparent @4xl:h-5")}
        style={{ "--fill": `${Math.max(0, Math.min(100, percent))}%` } as React.CSSProperties} />
      {hint && <p className="col-span-2 text-[11px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** An on/off setting: a label (and an optional line under it) with a switch on the right. */
export function Toggle({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-8">
      <span className="min-w-0">
        <span className="block text-[12px] font-medium text-foreground">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{description}</span>}
      </span>
      <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition-colors", checked ? "bg-foreground" : "bg-foreground/15")}>
        <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-background shadow-sm transition-transform", checked ? "translate-x-[16px]" : "translate-x-[2px]")} />
      </span>
    </button>
  )
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-foreground/10", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-foreground transition-[width] duration-200" style={{ width: `${percent}%` }} />
    </div>
  )
}

/** The box around a number field; the field inside is the 44 px (32 px with the border, side by side) target. */
const field = "flex items-center rounded-lg border border-border bg-background/40 px-2 focus-within:border-foreground/40 focus-within:ring-1 focus-within:ring-ring"

/**
 * A number box that keeps what's typed until it's a valid number, then reports it on Enter or when it loses focus.
 * A new value from outside (a drag, undo) replaces the text unless the box is being edited.
 */
export function NumberBox({ label, value, min, max, step = 0.1, suffix, onCommit, className, disabled }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  onCommit: (value: number) => void
  className?: string
  disabled?: boolean
}) {
  const rounded = String(Math.round(value * 1000) / 1000)
  const [text, setText] = React.useState(rounded)
  const [focused, setFocused] = React.useState(false)
  const commit = () => {
    const number = Number(text)
    if (text.trim() !== "" && Number.isFinite(number)) onCommit(Math.min(max, Math.max(min, number)))
    else setText(rounded)
  }
  return (
    <label className={cn("block min-w-0", className)}>
      <span className={cn(labelClass, "truncate")}>{label}</span>
      <span className={cn(field, "mt-1")}>
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={focused ? text : rounded}
          onFocus={() => { setText(rounded); setFocused(true) }}
          onBlur={() => { setFocused(false); commit() }}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
          className="h-11 min-w-0 flex-1 bg-transparent text-[12px] @4xl:h-[30px] text-foreground tabular-nums outline-none disabled:opacity-50 dark:[color-scheme:dark]"
        />
        {suffix && <span className="text-[11px] text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  )
}

export function TextBox({ label, value, onCommit, placeholder, maxLength = 200 }: { label: string; value: string; onCommit: (value: string) => void; placeholder?: string; maxLength?: number }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <input
        key={value}
        defaultValue={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onBlur={(event) => { if (event.target.value !== value) onCommit(event.target.value) }}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
        className="mt-1 h-11 w-full rounded-lg border border-border bg-background/40 px-2 text-[12px] outline-none focus:border-foreground/40 focus:ring-1 focus:ring-ring @4xl:h-8"
      />
    </label>
  )
}

/** A select in the same box as the other fields. */
export function SelectBox({ label, value, onChange, disabled, children }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-11 w-full rounded-lg border border-border bg-background/40 px-2 text-[12px] outline-none focus:border-foreground/40 focus-visible:ring-1 focus-visible:ring-ring dark:[color-scheme:dark] @4xl:h-8">
        {children}
      </select>
    </label>
  )
}

/** A secondary button in the panel: 44 px tall while stacked, 32 px side by side. */
export const smallButton = "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-foreground/[0.05] px-3 text-[12px] font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:h-8 @4xl:min-w-8 @4xl:px-2.5"

/** Toolbar buttons: quiet icons (and labels), 44 px targets while stacked, 32 px side by side. */
export const toolButton = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 @4xl:h-8 @4xl:min-w-8 @4xl:px-2"

export function Hint({ children, tone }: { children: React.ReactNode; tone?: "error" | "warn" }) {
  return <p className={cn("text-[11px] leading-4", tone === "error" ? "text-destructive" : tone === "warn" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{children}</p>
}

/** A box of read-only facts (the loudness status, the export summary). */
export function Facts({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className="space-y-1 rounded-lg bg-foreground/[0.04] px-3 py-2 text-[11px] leading-4 text-muted-foreground" {...rest}>{children}</div>
}

/**
 * A button that opens a menu below it (the header's More menu). Closes on Escape, a click outside or a choice; ↑ and ↓
 * move between items, and the first item takes the focus when it opens.
 */
export function MenuButton({ label, icon, menuLabel, align = "start", className, children }: {
  label: string
  icon: React.ReactNode
  menuLabel: string
  align?: "start" | "end"
  className?: string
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
    event.stopPropagation()
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <div ref={root} className={cn("relative", className)}>
      <button type="button" className={toolButton} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((value) => !value)}>
        {icon}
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
export function MenuItem({ icon, label, hint, onSelect, disabled }: { icon: React.ReactNode; label: string; hint?: string; onSelect: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="menuitem" disabled={disabled}
      className="flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] disabled:opacity-40 @4xl:h-8"
      onClick={onSelect}>
      <span className="text-muted-foreground [&_svg]:size-3.5" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-[11px] text-muted-foreground">{hint}</span>}
    </button>
  )
}

/**
 * A modal dialog with the editor's one dialog header (an icon, a 13 px title and a close button). Escape and a press
 * outside close it; Tab stays inside. It sits on document.body, above the app's floating controls.
 */
export function Dialog({ title, icon, onClose, children, testId }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode; testId?: string }) {
  const dialog = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()
  React.useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => before?.focus?.()
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); onClose() }
          if (event.key === "Tab") {
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)")]
            if (!items.length) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}
        className="flex max-h-[100svh] w-full max-w-md flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:max-h-[86svh] sm:rounded-2xl"
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-2">
          <span className="text-muted-foreground [&_svg]:size-4" aria-hidden="true">{icon}</span>
          <h2 id={titleId} className="text-[13px] font-semibold">{title}</h2>
          <button type="button" className="-mr-2 ml-auto flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:size-8" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

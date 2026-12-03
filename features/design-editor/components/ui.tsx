"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { ChevronRight, X } from "lucide-react"

import { cn } from "@/lib/utils"

import styles from "./design-editor.module.css"

/**
 * The Design Editor's building blocks, after the Video Editor's (features can't share components, so these are kept
 * in step by hand), in the Screen Recorder's language: settings are free rows under 13 px section titles
 * on a 4 px spacing scale, 11 px labels, 12 px controls that are 32 px tall side by side and 44 px tall while the editor
 * is stacked (phones and tablets; `@4xl` is the editor's own width). Settings few people change fold under More.
 */

/** Toolbar and small buttons: 44 px touch targets while stacked, compact once the panels sit side by side. */
export const toolButton = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 aria-pressed:text-foreground @4xl:h-8 @4xl:min-w-8"

/** A quiet filled button for actions inside the panels. */
export const softButton = "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-foreground/[0.05] px-3 text-[12px] font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:h-8"

/** An icon-only button inside a panel row. */
export const iconButton = "flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:size-8"

/** Text fields and selects. */
export const field = "h-11 w-full min-w-0 rounded-lg border border-transparent bg-foreground/[0.05] px-2.5 text-[12px] tabular-nums outline-none transition-colors hover:bg-foreground/[0.07] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:[color-scheme:dark] @4xl:h-8"

export const labelText = "text-[11px] text-muted-foreground"

export const divider = <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />

export function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/** A group of settings under a 13 px title. The heading names it for screen readers' heading navigation; the section
 * isn't labelled itself, so "Text" or "Speed" find the field, not the group. */
export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 border-t border-border/70 px-4 py-4 first:border-t-0">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h3 className="truncate text-[13px] font-semibold tracking-tight text-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Which More disclosures are open, kept while the inspector switches selections. */
const opened = new Map<string, boolean>()

/** Progressive disclosure: the settings few people change, folded under a More row at the end of a section. */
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

/** A short note under a group of settings. */
export function Hint({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return <p className="text-[11px] leading-4 text-muted-foreground" data-testid={testId}>{children}</p>
}

/** A labelled field: an 11 px label over a control. */
export function Field({ label, children, className }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className={cn(labelText, "truncate")}>{label}</span>
      {children}
    </label>
  )
}

/** A number field that edits as you type (merged into one undo step) and shows the stored value once you leave it. */
export function NumberInput({ name, label, value, min, max, step = 1, suffix, scale = 1, onChange, disabled }: {
  /** The accessible name. */
  name: string
  /** What's shown above the field; defaults to the name. */
  label?: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  /** Shown value = stored × scale (percent fields). */
  scale?: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  const shown = Math.round(value * scale * 1000) / 1000
  const [text, setText] = React.useState(String(shown))
  const [focused, setFocused] = React.useState(false)
  // While typing, the field keeps what was typed; otherwise it follows the stored value.
  const display = focused ? text : String(shown)
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={cn(labelText, "truncate")}>{label ?? name}</span>
      <span className="relative flex min-w-0">
        <input
          type="number"
          inputMode="decimal"
          className={cn(field, suffix && "pr-7")}
          value={display}
          min={min * scale}
          max={max * scale}
          step={step}
          disabled={disabled}
          aria-label={name}
          onFocus={() => { setText(String(shown)); setFocused(true) }}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            setText(event.target.value)
            const parsed = Number.parseFloat(event.target.value)
            if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed / scale)))
          }}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[11px] text-muted-foreground" aria-hidden="true">{suffix}</span>}
      </span>
    </label>
  )
}

/** A slider for a continuous amount, with its value on the right of the label. */
export function Range({ name, value, min, max, step, format, onChange, disabled }: { name: string; value: number; min: number; max: number; step: number; format: (value: number) => string; onChange: (value: number) => void; disabled?: boolean }) {
  const id = React.useId()
  const percent = ((value - min) / (max - min)) * 100
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
      <label htmlFor={id} className={labelText}>{name}</label>
      <span className="text-[11px] text-muted-foreground tabular-nums">{format(value)}</span>
      <input
        id={id}
        type="range"
        className={cn(styles.slider, "col-span-2 h-11 w-full cursor-pointer appearance-none bg-transparent @4xl:h-5")}
        style={{ "--fill": `${Math.max(0, Math.min(100, percent))}%` } as React.CSSProperties}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={name}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}

/** A fixed choice: a row of equal buttons. */
export function Choice<T extends string | number>({ label, value, options, onChange, columns, disabled, size = "panel" }: {
  label: string
  value: T | null
  options: readonly { value: T; label: React.ReactNode; title?: string; disabled?: boolean }[]
  onChange: (value: T) => void
  columns?: number
  disabled?: boolean
  /** Panels follow the editor's width; dialogs, the screen's. */
  size?: "panel" | "dialog"
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={cn(labelText, "mb-1.5")}>{label}</legend>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={value === option.value}
            title={option.title}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center gap-1 truncate rounded-lg border px-1.5 text-[12px] font-medium tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35",
              size === "panel" ? "@4xl:h-8" : "lg:h-8",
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

/** An on/off setting. */
export function SwitchRow({ label, name, checked, onChange, disabled }: { label: string; name?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={name} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 @4xl:min-h-8">
      <span className={labelText}>{label}</span>
      <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition-colors", checked ? "bg-emerald-600 dark:bg-emerald-500" : "bg-foreground/15")}>
        <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-white shadow-sm transition-transform", checked ? "translate-x-[16px]" : "translate-x-[2px]")} />
      </span>
    </button>
  )
}

/** A colour well with its hex value, as one field. */
export function ColorField({ label, name, value, onChange, disabled }: { label: string; name: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className={cn(labelText, "truncate")}>{label}</span>
      <span className={cn(field, "relative flex items-center gap-2 px-1.5", disabled && "opacity-50")}>
        <span className="size-6 shrink-0 rounded-md border border-foreground/15 @4xl:size-5" style={{ background: value }} aria-hidden="true" />
        <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground uppercase">{value}</span>
        <input type="color" value={value} disabled={disabled} aria-label={name} onChange={(event) => onChange(event.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </span>
    </label>
  )
}

/**
 * The editor's dialogs (Export, Keyboard shortcuts): one header bar with a 13 px title and a close button, a body that
 * scrolls, and an optional footer. On document.body, so the app's floating buttons can't sit on top. Focus moves in,
 * stays in while Tab cycles, and goes back to what opened it.
 */
export function Dialog({ title, icon, label, closeLabel, onClose, busy, testId, width = "max-w-md", footer, children }: {
  title: string
  icon?: React.ReactNode
  /** The dialog's accessible name when it differs from the title. */
  label?: string
  closeLabel: string
  onClose: () => void
  /** While true, Escape, the backdrop and the close button don't close it. */
  busy?: boolean
  testId?: string
  width?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const dialog = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()
  React.useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    return () => opener?.focus({ preventScroll: true })
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={label ? undefined : titleId}
        tabIndex={-1}
        data-testid={testId}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) { event.stopPropagation(); onClose() }
          if (event.key === "Tab") {
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input:not(:disabled), select:not(:disabled)")]
            if (!items.length) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}
        className={cn("flex max-h-[100svh] w-full flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:max-h-[86svh] sm:rounded-2xl", width)}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border py-1 pr-3 pl-5">
          {icon && <span className="text-muted-foreground [&_svg]:size-4" aria-hidden="true">{icon}</span>}
          <h2 id={titleId} className="text-[13px] font-semibold">{title}</h2>
          <button type="button" className="ml-auto flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 lg:size-8" aria-label={closeLabel} disabled={busy} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Tabs that never wrap: equal columns, labels that truncate. `idBase` ties each tab to its panel. */
export function Tabs<T extends string>({ label, value, tabs, onChange, idBase }: { label: string; value: T; tabs: readonly { value: T; label: string }[]; onChange: (value: T) => void; idBase: string }) {
  const move = (event: React.KeyboardEvent, index: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
    event.preventDefault()
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length]
    onChange(next.value)
    document.getElementById(`${idBase}-tab-${next.value}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className="grid shrink-0 gap-0.5 border-b border-border px-2 py-1.5" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map((tab, index) => (
        <button key={tab.value} id={`${idBase}-tab-${tab.value}`} type="button" role="tab" aria-selected={value === tab.value} aria-controls={`${idBase}-panel`} tabIndex={value === tab.value ? 0 : -1}
          onClick={() => onChange(tab.value)} onKeyDown={(event) => move(event, index)}
          className={cn("h-11 min-w-0 truncate rounded-lg px-1.5 text-[12px] font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8",
            value === tab.value ? "bg-foreground/[0.08] text-foreground" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground")}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/** A native select in the editor's field style. */
export function Select<T extends string>({ label, name, value, options, onChange }: { label: string; name?: string; value: T; options: readonly { value: T; label: string; group?: string }[]; onChange: (value: T) => void }) {
  const groups = [...new Set(options.map((option) => option.group ?? ""))]
  return (
    <Field label={label}>
      <select className={cn(field, "cursor-pointer pr-7")} value={value} aria-label={name ?? label} onChange={(event) => onChange(event.target.value as T)}>
        {groups.map((group) => group
          ? <optgroup key={group} label={group}>{options.filter((option) => option.group === group).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>
          : options.filter((option) => !option.group).map((option) => <option key={option.value} value={option.value}>{option.label}</option>))}
      </select>
    </Field>
  )
}

/** A row of colour swatches (a radio group), with a custom colour at the end; `none` adds a "no colour" choice. */
export function Swatches({ label, value, colors, onChange, none }: { label: string; value: string | null; colors: readonly string[]; onChange: (value: string | null) => void; none?: string }) {
  const custom = value !== null && !colors.includes(value)
  const ring = "ring-2 ring-foreground/70 ring-offset-2 ring-offset-background"
  const swatch = "relative size-11 shrink-0 rounded-lg outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring @4xl:size-6 @4xl:rounded-md"
  return (
    <fieldset className="min-w-0">
      <legend className={cn(labelText, "mb-1.5")}>{label}</legend>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {none && (
          <button type="button" role="radio" aria-checked={value === null} aria-label={none} title={none} onClick={() => onChange(null)}
            className={cn(swatch, "border border-border bg-background", value === null && ring)}>
            <span className="absolute inset-1 rounded-sm bg-[linear-gradient(135deg,transparent_45%,var(--destructive)_45%,var(--destructive)_55%,transparent_55%)]" aria-hidden="true" />
          </button>
        )}
        {colors.map((color) => (
          <button key={color} type="button" role="radio" aria-checked={value === color} aria-label={color} title={color} onClick={() => onChange(color)}
            className={cn(swatch, "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]", value === color && ring)} style={{ background: color }} />
        ))}
        <label className={cn(swatch, "cursor-pointer overflow-hidden bg-[conic-gradient(#f87171,#facc15,#4ade80,#38bdf8,#a78bfa,#f472b6,#f87171)]", custom && ring)} title="Custom colour">
          {custom && <span className="absolute inset-1.5 rounded-sm" style={{ background: value! }} aria-hidden="true" />}
          <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" value={value ?? "#ffffff"} aria-label={`${label}: custom colour`} onChange={(event) => onChange(event.target.value)} />
        </label>
      </div>
    </fieldset>
  )
}

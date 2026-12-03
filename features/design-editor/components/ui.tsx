"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { ChevronRight, X } from "lucide-react"

import { cn } from "@/lib/utils"

import styles from "./design-editor.module.css"

/**
 * The Design Editor's own building blocks, next to the shared studio kit (components/studio-editor/kit.tsx, which draws
 * the frame, tabs, folding sections, tiles and sliders): fields, choices, swatches, dialogs, a popover and the 2D pad.
 * 11 px labels and 12 px controls on a 4 px spacing scale, 32 px tall side by side and 44 px tall while the editor is
 * stacked (phones and tablets; `@4xl` is the editor's own width). Settings few people change fold under More.
 */

/** A quiet filled button for actions inside the panels. */
export const softButton = "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg bg-foreground/[0.05] px-3 text-[12px] font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:h-8"

/** An icon-only button inside a panel row. */
export const iconButton = "flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 @4xl:size-8"

/** Text fields and selects. */
export const field = "h-11 w-full min-w-0 rounded-lg border border-transparent bg-foreground/[0.05] px-2.5 text-[12px] tabular-nums outline-none transition-colors hover:bg-foreground/[0.07] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:[color-scheme:dark] @4xl:h-8"

export const labelText = "text-[11px] text-muted-foreground"

export function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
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

/**
 * A panel that opens under its trigger (the canvas-size picker). On document.body with fixed coordinates, clamped to
 * the screen, so a narrow phone or the top bar's overflow never clips it. Closes on Escape, a click outside or a choice.
 */
export function Popover({ label, trigger, triggerClassName, triggerLabel, testId, width = 340, children }: {
  /** The panel's accessible name. */
  label: string
  trigger: React.ReactNode
  triggerClassName: string
  /** The trigger's accessible name. */
  triggerLabel: string
  testId?: string
  width?: number
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [place, setPlace] = React.useState<{ left: number; top: number; maxHeight: number } | null>(null)
  const button = React.useRef<HTMLButtonElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)
  const panelId = React.useId()
  const close = React.useCallback(() => setOpen(false), [])
  React.useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const rect = button.current?.getBoundingClientRect()
      if (!rect) return
      const shown = Math.min(width, window.innerWidth - 24)
      const left = Math.max(12, Math.min(window.innerWidth - shown - 12, rect.left + rect.width / 2 - shown / 2))
      setPlace({ left, top: rect.bottom + 6, maxHeight: window.innerHeight - rect.bottom - 18 })
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [open, width])
  React.useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>("button, select, input")?.focus({ preventScroll: true })
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); button.current?.focus() }
    }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [open])
  return (
    <>
      <button ref={button} type="button" className={triggerClassName} aria-label={triggerLabel} title={triggerLabel} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)} data-testid={testId}>
        {trigger}
      </button>
      {open && place && createPortal(
        <div ref={panel} id={panelId} role="dialog" aria-label={label}
          className="fixed z-[105] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none"
          style={{ left: place.left, top: place.top, width: Math.min(width, window.innerWidth - 24), maxHeight: Math.max(200, place.maxHeight) }}>
          {children(close)}
        </div>,
        document.body,
      )}
    </>
  )
}

/**
 * A 2D pad: drag the knob, or use the arrow keys (Shift for bigger steps, Home to centre), to set two values at once,
 * such as the screenshot's place or its tilt. One slider for assistive tech, with both values in aria-valuetext.
 */
export function PositionPad({ label, x, y, min, max, step = 1, onChange, onCommit, valueText, backdrop, disabled, testId }: {
  label: string
  x: number
  y: number
  min: number
  max: number
  step?: number
  /** While dragging or for each key press; `key` merges a drag into one undo step. */
  onChange: (x: number, y: number) => void
  onCommit?: () => void
  valueText: string
  backdrop?: string
  disabled?: boolean
  testId?: string
}) {
  const pad = React.useRef<HTMLDivElement>(null)
  const dragging = React.useRef(false)
  const span = max - min
  const toPercent = (value: number) => Math.min(100, Math.max(0, ((value - min) / span) * 100))
  const round = (value: number) => Math.round(Math.min(max, Math.max(min, value)) / step) * step
  const fromPointer = (event: React.PointerEvent) => {
    const rect = pad.current!.getBoundingClientRect()
    const px = (event.clientX - rect.left) / rect.width
    const py = (event.clientY - rect.top) / rect.height
    onChange(round(min + px * span), round(min + py * span))
  }
  return (
    <div
      ref={pad}
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={x}
      aria-valuetext={valueText}
      aria-orientation="horizontal"
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      data-testid={testId}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        dragging.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus({ preventScroll: true })
        fromPointer(event)
      }}
      onPointerMove={(event) => { if (dragging.current) fromPointer(event) }}
      onPointerUp={() => { if (dragging.current) { dragging.current = false; onCommit?.() } }}
      onPointerCancel={() => { dragging.current = false }}
      onKeyDown={(event) => {
        if (disabled) return
        const by = (event.shiftKey ? 10 : 1) * step
        const moves: Record<string, [number, number]> = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }
        if (event.key === "Home") { event.preventDefault(); event.stopPropagation(); onChange(round((min + max) / 2), round((min + max) / 2)); return }
        const move = moves[event.key]
        if (!move) return
        event.preventDefault()
        // Keep the arrows away from the editor's own shortcuts (nudging a layer).
        event.stopPropagation()
        onChange(round(x + move[0]), round(y + move[1]))
      }}
      onKeyUp={(event) => { if (event.key.startsWith("Arrow") || event.key === "Home") onCommit?.() }}
      className={cn("relative aspect-[4/3] w-full touch-none overflow-hidden rounded-xl border border-border bg-foreground/[0.04] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
        disabled ? "opacity-50" : "cursor-crosshair")}
      style={backdrop ? { background: backdrop } : undefined}
    >
      <span className="absolute inset-0 bg-background/55 dark:bg-black/45" aria-hidden="true" />
      <span className="absolute inset-[10%] rounded-lg border border-foreground/15 bg-[linear-gradient(to_right,color-mix(in_oklab,var(--foreground)_10%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--foreground)_10%,transparent)_1px,transparent_1px)] bg-[size:25%_25%]" aria-hidden="true" />
      <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/25" aria-hidden="true" />
      <span className="absolute inset-x-0 top-1/2 h-px bg-foreground/25" aria-hidden="true" />
      <span className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-white/35 shadow-[0_2px_8px_rgb(0_0_0/0.35)] backdrop-blur-sm transition-[left,top] duration-75" aria-hidden="true"
        style={{ left: `${toPercent(x)}%`, top: `${toPercent(y)}%` }}>
        <span className="absolute inset-[7px] rounded-full bg-white" />
      </span>
    </div>
  )
}

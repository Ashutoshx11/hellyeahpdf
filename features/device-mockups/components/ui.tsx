"use client"

import * as React from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

import styles from "./device-mockups.module.css"

/**
 * The settings panel's building blocks, in the Screen Recorder's language: free rows under 13 px section titles, a
 * fixed choice as a row of equal buttons that never wrap their labels, sliders for continuous amounts, and the
 * settings few people change folded under a "More" row. 32 px controls side by side (@4xl), 44 px stacked.
 */

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="space-y-3 border-b border-border px-4 py-4 last:border-b-0">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h2 id={id} className="truncate text-[13px] font-semibold tracking-tight text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Which "More" rows are open, kept while the page re-renders. */
const opened = new Map<string, boolean>()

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

export const choiceClass = (active: boolean) => cn(
  "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-1.5 text-[11px] font-medium whitespace-nowrap tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:h-8",
  active ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-transparent bg-foreground/[0.04] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
)

export function Choice<T extends string>({ label, value, options, onChange, hideLabel }: {
  label: string
  value: T | null
  options: { value: T; label: string; title?: string }[]
  onChange: (value: T) => void
  hideLabel?: boolean
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={cn("mb-1.5 text-[11px] text-muted-foreground", hideLabel && "sr-only")}>{label}</legend>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={value === option.value} title={option.title} onClick={() => onChange(option.value)} className={choiceClass(value === option.value)}>
            <span className="truncate">{option.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function SliderRow({ label, value, min, max, step = 1, suffix = "", onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  onChange: (value: number) => void
}) {
  const id = React.useId()
  const percent = ((value - min) / (max - min)) * 100
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="text-[11px] text-muted-foreground">{label}</label>
      <span className="text-[11px] text-muted-foreground tabular-nums">{value}{suffix}</span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))}
        className={cn(styles.slider, "col-span-2 h-11 w-full cursor-pointer appearance-none bg-transparent @4xl:h-5")}
        style={{ "--fill": `${Math.max(0, Math.min(100, percent))}%` } as React.CSSProperties} />
    </div>
  )
}

/** Header and small buttons: 44 px touch targets while stacked, 32 px once the panels sit side by side. */
export const toolButton = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 @4xl:h-8 @4xl:min-w-8"

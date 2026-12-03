"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/** Compact, labelled controls for the editor's side panel (the same look as the other image tools' settings). */

export const labelClass = "text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
const boxClass = "flex h-8 min-w-0 items-center rounded-lg border border-border bg-background/40 px-2 focus-within:border-primary focus-within:ring-1 focus-within:ring-ring"

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="space-y-3 border-b border-border px-4 py-4 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <h3 id={id} className="text-[12px]/[16px] font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Slider({ label, value, min, max, step = 1, suffix = "", onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  onChange: (value: number) => void
}) {
  const id = React.useId()
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={labelClass}>{label}</label>
        <span className="font-mono text-[11px] text-foreground tabular-nums">{Math.round(value * 100) / 100}{suffix}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="mt-1.5 w-full accent-foreground" />
    </div>
  )
}

/**
 * A number box that keeps what's typed until it's a valid number, then reports it. `value` from outside
 * (a drag on the canvas, undo) replaces the text unless the box is being edited.
 */
export function NumberInput({ label, value, min = -100_000, max = 100_000, step = 1, suffix, onChange, className }: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  suffix?: string
  onChange: (value: number) => void
  className?: string
}) {
  const rounded = Math.round(value * 100) / 100
  const [text, setText] = React.useState(String(rounded))
  const [focused, setFocused] = React.useState(false)
  const shown = focused ? text : String(rounded)
  return (
    <label className={cn("block min-w-0", className)}>
      <span className={labelClass}>{label}</span>
      <span className={cn(boxClass, "mt-1")}>
        <input
          type="number"
          aria-label={label}
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={shown}
          onFocus={() => { setText(String(rounded)); setFocused(true) }}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            setText(event.target.value)
            const number = Number(event.target.value)
            if (event.target.value !== "" && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)))
          }}
          className="h-full w-full min-w-0 bg-transparent font-mono text-[11px] text-foreground tabular-nums outline-none dark:[color-scheme:dark]"
        />
        {suffix && <span className="pl-1 text-[11px] text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  )
}

export function ColorInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label className={cn("block min-w-0", disabled && "opacity-40")}>
      <span className={labelClass}>{label}</span>
      <span className={cn(boxClass, "mt-1 gap-2")}>
        <input type="color" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed" />
        <span className="truncate font-mono text-[11px] text-muted-foreground uppercase">{value}</span>
      </span>
    </label>
  )
}

export function Select<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; className?: string }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className={labelClass}>{label}</span>
      <span className={cn(boxClass, "mt-1 px-1")}>
        <select value={value} onChange={(event) => onChange(event.target.value as T)} className="w-full min-w-0 bg-transparent text-[11px] text-foreground outline-none dark:[color-scheme:dark]">
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </span>
    </label>
  )
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: React.ReactNode; title: string }[]; onChange: (value: T) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className={labelClass}>{label}</legend>
      <div className="mt-1 grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            title={option.title}
            aria-label={option.title}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-8 items-center justify-center rounded-lg border text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === option.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-3.5 accent-foreground" />
      {label}
    </label>
  )
}

export function IconButton({ label, onClick, disabled, children, pressed, className }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; pressed?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30", className)}
    >
      {children}
    </button>
  )
}

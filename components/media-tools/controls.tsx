"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/** Small settings controls for the media tools' side panels (video now, audio next), matching the image tools. */

export const labelClass = "text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"

export function Segmented<T extends string>({ label, value, options, onChange, columns }: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean; title?: string }[]
  onChange: (value: T) => void
  columns?: number
}) {
  return (
    <fieldset>
      <legend className={labelClass}>{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-9 rounded-xl border px-2 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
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
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={labelClass}>{label}</label>
        <span className="font-mono text-[11px] text-foreground tabular-nums">{value}{suffix}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="mt-2.5 w-full accent-foreground" />
      {hint && <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** A number box that can be left empty (`undefined`) and keeps what's typed until it's a valid number. */
export function NumberField({ label, value, placeholder, suffix, min = 1, max = 100_000, step = 1, onChange }: {
  label: string
  value: number | undefined
  placeholder?: string
  suffix?: string
  min?: number
  max?: number
  /** Below 1 allows decimals (inches), rounded to two places. */
  step?: number
  onChange: (value: number | undefined) => void
}) {
  const round = (number: number) => (step < 1 ? Math.round(number * 100) / 100 : Math.round(number))
  const [text, setText] = React.useState(value === undefined ? "" : String(value))
  const [shown, setShown] = React.useState(value)
  // A new value from outside (a preset, a reset) replaces what's typed; typing itself never fights the cursor.
  if (value !== shown) {
    setShown(value)
    if (!(text === "" ? value === undefined : Number(text) === value)) setText(value === undefined ? "" : String(value))
  }
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <span className="mt-2 flex h-10 items-center rounded-xl border border-border bg-background/30 px-3 focus-within:border-primary">
        <input
          type="number"
          inputMode={step < 1 ? "decimal" : "numeric"}
          min={min}
          max={max}
          step={step}
          value={text}
          placeholder={placeholder}
          onChange={(event) => {
            setText(event.target.value)
            const number = Number(event.target.value)
            if (event.target.value === "") onChange(undefined)
            else if (Number.isFinite(number) && number >= min) onChange(Math.min(max, round(number)))
          }}
          className="min-w-0 flex-1 bg-transparent text-[12px]/[16px] text-foreground outline-none placeholder:text-muted-foreground/60 dark:[color-scheme:dark]"
        />
        {suffix && <span className="text-[11px] text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  )
}

export function Toggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center gap-3 rounded-xl border border-border bg-background/30 p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="min-w-0 flex-1"><span className="block text-[12px]/[16px] font-medium">{label}</span><span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{description}</span></span>
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted")}><span className={cn("absolute top-0.5 size-4 rounded-full shadow-sm transition-transform", checked ? "translate-x-[18px] bg-primary-foreground" : "translate-x-0.5 bg-white dark:bg-foreground/80")} /></span>
    </button>
  )
}

export function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">{children}</p>
}

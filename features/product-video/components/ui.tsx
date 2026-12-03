"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

import styles from "./product-video.module.css"

/**
 * The inspector's building blocks, after the Screen Recorder's (and OpenScreen's editor rules): settings are rows
 * under sentence-case section labels, not cards; a fixed choice is a row of equal buttons; sliders are for amounts.
 * 44 px touch targets while the layout is stacked, compact once the panels sit side by side.
 */

export function Section({ title, children, action, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className={cn("space-y-3 px-4 py-4", className)}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <h3 id={id} className="text-[12px] font-semibold text-foreground/85">{title}</h3>
        {action}
      </div>
      {children}
    </section>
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
              "flex h-11 min-w-0 items-center justify-center gap-1 truncate rounded-lg border px-1.5 text-[11px] font-medium tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:h-8",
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

export function SliderRow({ label, value, min, max, step = 1, format, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  onChange: (value: number) => void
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
      <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition-colors", checked ? "bg-[var(--timeline-playhead)]" : "bg-foreground/15")}>
        <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-white shadow-sm transition-transform", checked ? "translate-x-[16px]" : "translate-x-[2px]")} />
      </span>
    </button>
  )
}

const SWATCHES = ["#7c6cff", "#0f9f6e", "#ff6a1f", "#e11d48", "#0ea5e9", "#a78bfa", "#c2410c", "#eab308"]

export function ColorRow({ label, value, onChange, swatches = SWATCHES }: { label: string; value: string; onChange: (value: string) => void; swatches?: string[] }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[11px] text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((swatch) => (
          <button key={swatch} type="button" aria-label={`${label}: ${swatch}`} aria-pressed={value.toLowerCase() === swatch} onClick={() => onChange(swatch)}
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

const fieldClass = "w-full min-w-0 rounded-lg border border-input bg-background/60 px-2.5 text-[12px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"

export function TextField({ label, value, onChange, multiline, placeholder, maxLength = 200, testId }: {
  label: string
  value: string
  onChange: (value: string) => void
  multiline?: boolean
  placeholder?: string
  maxLength?: number
  testId?: string
}) {
  const id = React.useId()
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-[11px] text-muted-foreground">{label}</label>
      {multiline ? (
        <textarea id={id} value={value} maxLength={maxLength} placeholder={placeholder} rows={2} onChange={(event) => onChange(event.target.value)} data-testid={testId}
          className={cn(fieldClass, "min-h-16 resize-y py-2 leading-snug")} />
      ) : (
        <input id={id} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} data-testid={testId}
          className={cn(fieldClass, "h-11 @4xl:h-8")} />
      )}
    </div>
  )
}

export function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const id = React.useId()
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-[11px] text-muted-foreground">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)} className={cn(fieldClass, "h-11 cursor-pointer @4xl:h-8")}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  )
}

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

export const seconds = (value: number) => `${value.toFixed(1)} s`

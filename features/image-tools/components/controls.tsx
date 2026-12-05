"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Small settings controls for the image tools' side panels, matching the PDF tools' settings. Controls are 32 px tall
 * when the settings sit beside the files and 44 px when the page stacks (`@4xl` is ToolPage's own width).
 */

const labelClass = "text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"

export function Segmented<T extends string>({ label, value, options, onChange, columns }: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean; title?: string }[]
  onChange: (value: T) => void
  /** A number of columns, or "fit" to give each option the room its label needs, so no label wraps. */
  columns?: number | "fit"
}) {
  return (
    <fieldset>
      <legend className={labelClass}>{label}</legend>
      <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: columns === "fit" ? `repeat(${options.length}, minmax(max-content, 1fr))` : `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-11 rounded-lg border px-2 text-[11px] font-medium outline-none @4xl:min-h-8 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
              value === option.value ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border bg-background/30 text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              columns === "fit" && "whitespace-nowrap",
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
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))}
        style={{ "--fill": `${max === min ? 0 : ((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        className="studio-range mt-1 block h-11 w-full cursor-pointer appearance-none bg-transparent outline-none @4xl:h-6" />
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
      <span className="mt-2 flex h-11 items-center rounded-lg border border-border bg-background/30 px-3 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring @4xl:h-8">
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

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <span className="mt-2 flex h-11 items-center gap-2 rounded-lg border border-border bg-background/30 px-2 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring @4xl:h-8">
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
        <span className="font-mono text-[11px] text-muted-foreground uppercase">{value}</span>
      </span>
    </label>
  )
}

export function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">{children}</p>
}

const FORMAT_OPTIONS = [
  { value: "jpeg", label: "JPG" },
  { value: "png", label: "PNG" },
  { value: "webp", label: "WebP" },
  { value: "avif", label: "AVIF" },
] as const

/** Output format buttons. Formats this browser can't save are shown but disabled, with the reason on hover. */
export function FormatField<T extends string>({ label, value, encodable, keep, onChange }: {
  label: string
  value: T
  encodable: ReadonlySet<string>
  /** Adds a "Same as original" choice with this label. */
  keep?: string
  onChange: (value: T) => void
}) {
  const options = [
    ...(keep ? [{ value: "keep", label: keep }] : []),
    ...FORMAT_OPTIONS.map((option) => ({ ...option, disabled: !encodable.has(option.value), title: encodable.has(option.value) ? undefined : `This browser can’t save ${option.label} images` })),
  ] as { value: T; label: string; disabled?: boolean; title?: string }[]
  return <Segmented label={label} value={value} options={options} onChange={onChange} columns={keep ? 3 : 4} />
}

/**
 * Rarely used settings, folded under "More". It opens by itself when one of them is already changed (`changed`), so
 * a setting that affects the result is never hidden without a hint.
 */
export function MoreSettings({ children, changed = false, label = "More settings" }: { children: React.ReactNode; changed?: boolean; label?: string }) {
  const [open, setOpen] = React.useState(changed)
  const id = React.useId()
  return (
    <div className="border-t border-border/60 pt-2">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="-mx-1 flex h-11 w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md px-1 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8">
        <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
        {label}
        {changed && !open && <span className="ml-auto size-1.5 rounded-full bg-foreground/60" aria-label="Some are changed" role="img" />}
      </button>
      {open && <div id={id} className="mt-3 space-y-5">{children}</div>}
    </div>
  )
}

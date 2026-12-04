"use client"

import * as React from "react"

import { PanelSection, SliderField } from "@/components/studio-editor/kit"
import { cn } from "@/lib/utils"

/**
 * Compact, labelled controls for the editor's panels, on the studio editor kit: 32 px tall side by side, 44 px while
 * the editor is stacked (`@4xl` is the editor frame's own width).
 */

export const labelClass = "text-[11px] text-muted-foreground"
const boxClass = "flex h-11 min-w-0 items-center rounded-lg border border-transparent bg-foreground/[0.05] px-2.5 transition-colors hover:bg-foreground/[0.07] focus-within:border-ring focus-within:ring-1 focus-within:ring-ring @4xl:h-8"

/** A folding group of settings (the kit's PanelSection); its fold is remembered by title. */
export function Section({ title, children, action, id }: { title: string; children: React.ReactNode; action?: React.ReactNode; id?: string }) {
  return <PanelSection id={`ie-${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} title={title} action={action}>{children}</PanelSection>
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
  return <SliderField label={label} value={value} min={min} max={max} step={step} format={(shown) => `${Math.round(shown * 100) / 100}${suffix}`} onChange={onChange} />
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
      <span className={cn(boxClass, "mt-1.5")}>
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
          className="h-full w-full min-w-0 bg-transparent text-[12px] text-foreground tabular-nums outline-none dark:[color-scheme:dark]"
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
      <span className={cn(boxClass, "mt-1.5 gap-2")}>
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
      <span className={cn(boxClass, "mt-1.5 px-1.5")}>
        <select value={value} onChange={(event) => onChange(event.target.value as T)} className="w-full min-w-0 bg-transparent text-[12px] text-foreground outline-none dark:[color-scheme:dark]">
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
      <div className="mt-1.5 grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            title={option.title}
            aria-label={option.title}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-11 items-center justify-center rounded-lg border text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8",
              value === option.value ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground",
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
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[12px] text-foreground @4xl:min-h-0">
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
      className={cn("flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 @4xl:size-8", className)}
    >
      {children}
    </button>
  )
}

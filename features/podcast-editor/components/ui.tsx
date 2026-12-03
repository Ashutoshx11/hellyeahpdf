"use client"

import * as React from "react"

import { labelClass } from "@/components/media-tools/controls"
import { cn } from "@/lib/utils"

/** Small building blocks for the editor's side panel. */

export function Panel({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="space-y-3 border-b border-border px-4 py-4 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <h3 id={id} className="text-xs font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${percent}%` }} />
    </div>
  )
}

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
      <span className={labelClass}>{label}</span>
      <span className="mt-1.5 flex items-center rounded-lg @4xl:h-8 border border-border bg-background/40 px-2 focus-within:border-primary focus-within:ring-1 focus-within:ring-ring">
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
          className="h-11 min-w-0 flex-1 bg-transparent font-mono @4xl:h-full text-[11px] text-foreground tabular-nums outline-none disabled:opacity-50 dark:[color-scheme:dark]"
        />
        {suffix && <span className="text-[10px] text-muted-foreground">{suffix}</span>}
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
        className="mt-1.5 h-11 w-full rounded-lg @4xl:h-8 border border-border bg-background/40 px-2 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-ring"
      />
    </label>
  )
}

/** 40px tall while the editor is stacked (phones, tablets), compact beside the timeline. */
export const smallButton = "inline-flex h-11 items-center @4xl:h-8 justify-center gap-1.5 rounded-lg border border-border bg-background/40 px-2.5 text-[11px] font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"

export function Hint({ children, tone }: { children: React.ReactNode; tone?: "error" | "warn" }) {
  return <p className={cn("text-[10px] leading-4", tone === "error" ? "text-destructive" : tone === "warn" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{children}</p>
}

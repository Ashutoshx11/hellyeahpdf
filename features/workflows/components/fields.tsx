"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { getOption, type Field, type NodeOptions } from "../model/nodes"

const control = "w-full min-w-0 rounded-lg border border-border bg-foreground/[0.03] text-foreground outline-none transition-colors hover:border-foreground/20 focus:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
const sizes = { compact: "h-7 px-2 text-[11px]", full: "h-9 px-3 text-[12px]" } as const

/**
 * One setting. `compact` is the size on a node card (the same control as the inspector, smaller), and stops
 * key presses from reaching the canvas so typing never moves or deletes a node.
 */
export function FieldControl({ field, options, onChange, disabled, size = "full", idPrefix }: {
  field: Field; options: NodeOptions; onChange: (key: string, value: unknown) => void; disabled?: boolean; size?: "compact" | "full"; idPrefix: string
}) {
  const id = `${idPrefix}-${field.key}`
  const value = getOption(options, field.key)
  const compact = size === "compact"
  const label = (
    <label htmlFor={id} className={compact ? "min-w-0 shrink-0 truncate text-[11px] text-muted-foreground" : "block text-[11px] font-medium text-muted-foreground"}>
      {field.label}
    </label>
  )
  const stop = compact ? { onKeyDown: (event: React.KeyboardEvent) => event.stopPropagation(), onPointerDown: (event: React.PointerEvent) => event.stopPropagation() } : {}
  const className = `${control} ${sizes[size]} ${compact ? "nodrag" : ""}`

  let input: React.ReactNode
  if (field.input === "toggle") {
    return (
      <label htmlFor={id} className={`flex items-center gap-2 ${compact ? "nodrag text-[11px]" : "text-xs"} ${disabled ? "opacity-50" : ""}`} {...stop}>
        <input id={id} type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(field.key, event.target.checked)} className="size-3.5 accent-foreground" />
        <span className="min-w-0 truncate">{field.label}</span>
      </label>
    )
  } else if (field.input === "select") {
    const index = field.options!.findIndex(([choice]) => choice === value)
    input = (
      // The browser's own list, drawn like the other fields with a quiet chevron.
      <span className="relative block min-w-0">
        <select id={id} value={index < 0 ? "" : String(index)} disabled={disabled} onChange={(event) => onChange(field.key, field.options![Number(event.target.value)][0])} className={`${className} cursor-pointer appearance-none ${compact ? "pr-6" : "pr-8"}`} {...stop}>
          {index < 0 && <option value="" disabled>Choose…</option>}
          {field.options!.map(([choice, text], position) => <option key={String(choice)} value={String(position)}>{text}</option>)}
        </select>
        <ChevronDown className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground ${compact ? "right-1.5 size-3" : "right-2.5 size-3.5"}`} aria-hidden="true" />
      </span>
    )
  } else if (field.input === "number") {
    input = (
      <span className="flex min-w-0 items-center gap-1.5">
        <NumberInput id={id} value={Number(value)} min={field.min} max={field.max} step={field.step} disabled={disabled} className={className} onChange={(next) => onChange(field.key, next)} stop={stop} />
        {field.suffix && <span className="shrink-0 text-[11px] text-muted-foreground">{field.suffix}</span>}
      </span>
    )
  } else if (field.input === "color") {
    input = <input id={id} type="color" value={String(value)} disabled={disabled} onChange={(event) => onChange(field.key, event.target.value)} className={`${className} p-0.5`} {...stop} />
  } else {
    input = (
      <input id={id} type={field.input === "password" ? "password" : "text"} value={String(value ?? "")} placeholder={field.placeholder} disabled={disabled}
        autoComplete={field.input === "password" ? "new-password" : "off"} spellCheck={false}
        onChange={(event) => onChange(field.key, event.target.value)} className={className} {...stop} />
    )
  }

  if (compact) return <div className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] items-center gap-2">{label}{input}</div>
  return (
    <div className="space-y-1.5">
      {label}
      {input}
      {field.hint && <p className="text-[11px] leading-4 text-muted-foreground">{field.hint}</p>}
    </div>
  )
}

/** A number box that lets you clear it while typing, and only reports numbers. */
function NumberInput({ id, value, min, max, step, disabled, className, onChange, stop }: {
  id: string; value: number; min?: number; max?: number; step?: number; disabled?: boolean; className: string; onChange: (value: number) => void; stop: object
}) {
  const [draft, setDraft] = React.useState<string | null>(null)
  return (
    <input id={id} type="number" inputMode="decimal" min={min} max={max} step={step ?? 1} disabled={disabled}
      value={draft ?? (Number.isFinite(value) ? String(value) : "")}
      onChange={(event) => {
        setDraft(event.target.value)
        const next = Number(event.target.value)
        if (event.target.value.trim() !== "" && Number.isFinite(next)) onChange(next)
      }}
      onBlur={() => setDraft(null)}
      className={className} {...stop} />
  )
}

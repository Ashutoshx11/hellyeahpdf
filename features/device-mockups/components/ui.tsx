"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Device Mockups' own small parts on top of the studio editor kit (components/studio-editor/kit.tsx): a popover for
 * the top bar's canvas size and export options, and a row of equal choice buttons. Sizes follow the kit: 13/12/11 px
 * text on a 4 px grid, controls 32 px tall side by side (@4xl) and 44 px while the editor is stacked.
 */

/** A button that opens a small panel under it. Closes on Escape (focus goes back to the button) or a click outside. */
export function Popover({ label, menuLabel = label, trigger, buttonClassName, align = "end", disabled, testId, children }: {
  label: string
  menuLabel?: string
  trigger: React.ReactNode
  buttonClassName: string
  align?: "start" | "center" | "end"
  disabled?: boolean
  testId?: string
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const button = React.useRef<HTMLButtonElement>(null)
  const panel = React.useId()
  React.useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [open])
  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" className={buttonClassName} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panel : undefined}
        aria-label={label} title={label} disabled={disabled} data-testid={testId} onClick={() => setOpen((value) => !value)}>
        {trigger}
      </button>
      {open && (
        <div id={panel} role="dialog" aria-label={menuLabel}
          className={cn(
            "absolute top-full z-50 mt-2 w-72 max-w-[calc(100vw-24px)] space-y-3 rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl shadow-black/20",
            align === "end" ? "right-0" : align === "start" ? "left-0" : "left-1/2 -translate-x-1/2",
          )}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export const choiceClass = (active: boolean) => cn(
  "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[12px] font-medium whitespace-nowrap tabular-nums outline-none transition-[background-color,color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 @4xl:h-8",
  active ? "bg-background text-foreground shadow-sm ring-1 ring-border dark:bg-foreground/[0.09] dark:ring-foreground/[0.06]" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
)

/** A fixed choice as one segmented row of equal buttons (Format: PNG · JPG · WebP). */
export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T | null
  options: { value: T; label: string; title?: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="mb-1.5 text-[12px] text-foreground/85">{label}</legend>
      <div className="grid gap-1 rounded-xl border border-border bg-foreground/[0.03] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={value === option.value} title={option.title} onClick={() => onChange(option.value)} className={choiceClass(value === option.value)}>
            <span className="truncate">{option.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** Small icon and text buttons inside the panels. */
export const toolButton = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 @4xl:h-8 @4xl:min-w-8"

/** The size of an element's content box, kept up to date. */
export function useElementSize<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  React.useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

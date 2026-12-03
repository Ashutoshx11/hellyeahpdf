"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A button that opens a menu below it (an editor toolbar's More menu). Closes on Escape, a click outside or a choice;
 * ↑ and ↓ move between items, and the first item takes the focus when it opens. The editor passes its own toolbar
 * button style, so the trigger matches the buttons next to it.
 */
export function MenuButton({ label, icon, text, menuLabel, disabled, align = "start", className, buttonClassName, testId, children }: {
  label: string
  icon: React.ReactNode
  text?: React.ReactNode
  menuLabel: string
  disabled?: boolean
  align?: "start" | "end"
  className?: string
  buttonClassName: string
  testId?: string
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const root = React.useRef<HTMLDivElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus()
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); setOpen(false); root.current?.querySelector<HTMLElement>("button")?.focus() }
    }
    window.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [open])
  const move = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    // Keep ↑/↓ inside the menu, away from the editor's own keyboard shortcuts.
    event.stopPropagation()
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <div ref={root} className={cn("relative", className)}>
      <button type="button" className={buttonClassName} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} disabled={disabled} onClick={() => setOpen((value) => !value)} data-testid={testId}>
        {icon}{text}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={menuLabel} onKeyDown={move}
          className={cn("absolute top-full z-40 mt-1 w-64 max-w-[calc(100vw-32px)] rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl", align === "end" ? "right-0" : "left-0")}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** One item in a MenuButton's menu: an icon, a label and an optional hint on the right. 44 px tall on touch layouts. */
export function MenuItem({ icon, label, hint, disabled, onSelect, testId, className }: { icon: React.ReactNode; label: string; hint?: string; disabled?: boolean; onSelect: () => void; testId?: string; className?: string }) {
  return (
    <button type="button" role="menuitem" data-testid={testId} disabled={disabled}
      className={cn("flex h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] outline-none hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] disabled:opacity-40", className)}
      onClick={onSelect}>
      <span className="text-muted-foreground [&_svg]:size-3.5" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-[11px] text-muted-foreground">{hint}</span>}
    </button>
  )
}

export const MenuDivider = () => <div className="my-1 h-px bg-border" role="separator" />

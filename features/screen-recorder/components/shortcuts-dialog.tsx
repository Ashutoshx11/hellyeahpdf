"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { Keyboard, RotateCcw, X } from "lucide-react"

import { cn } from "@/lib/utils"

import {
  bindingFromEvent, bindingsEqual, DEFAULT_SHORTCUTS, findConflict, FIXED_SHORTCUTS, formatBinding, setShortcuts, SHORTCUT_GROUPS, SHORTCUT_LABELS,
  type ShortcutAction,
} from "../lib/shortcuts"
import { useShortcuts } from "../hooks/use-shortcuts"
import { softButton, toolButton } from "./ui"

/**
 * Every editor shortcut, each one rebindable: choose Change, press the new keys (Esc to keep the old ones). A key
 * already used by another action is refused with its name. Choices are remembered in this browser.
 */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const config = useShortcuts()
  const [listening, setListening] = React.useState<ShortcutAction | null>(null)
  const [message, setMessage] = React.useState<{ action: ShortcutAction; text: string } | null>(null)
  const dialog = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()

  React.useEffect(() => { dialog.current?.focus() }, [])

  // While listening, the next key press is the new binding; nothing else on the page sees it.
  React.useEffect(() => {
    if (!listening) return
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.key === "Escape") { setListening(null); return }
      const binding = bindingFromEvent(event)
      if (!binding) return
      const conflict = findConflict(binding, listening, config)
      if (conflict) {
        const owner = conflict.type === "fixed" ? conflict.label : SHORTCUT_LABELS[conflict.action]
        setMessage({ action: listening, text: `${formatBinding(binding)} is already “${owner}”. Press another key, or Esc.` })
        return
      }
      setShortcuts({ ...config, [listening]: binding })
      setMessage(null)
      setListening(null)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [listening, config])

  const changed = (action: ShortcutAction) => !bindingsEqual(config[action], DEFAULT_SHORTCUTS[action])
  const anyChanged = Object.keys(DEFAULT_SHORTCUTS).some((action) => changed(action as ShortcutAction))

  // On document.body, so the workspace's floating controls can't sit on top of it.
  return createPortal(
    // On body it's outside the editor's container, so it measures its own width for the compact (@4xl) sizes.
    <div className="@container fixed inset-0 z-[110] flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="shortcuts-dialog"
        onKeyDown={(event) => {
          if (listening) return
          if (event.key === "Escape") { event.stopPropagation(); onClose() }
          if (event.key === "Tab") {
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)")]
            if (!items.length) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}
        className="flex max-h-[100svh] w-full max-w-lg flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:max-h-[86svh] sm:rounded-2xl"
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-2">
          <Keyboard className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id={titleId} className="text-[13px] font-semibold">Keyboard shortcuts</h2>
          <button type="button" className="-mr-2 ml-auto flex size-11 @4xl:size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close shortcuts" onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <p className="text-[11px] leading-4 text-muted-foreground">Choose Change and press the new keys. Shortcuts don’t work while you type in a field. Your choices are kept in this browser.</p>
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h3 className="mb-1.5 text-[12px] font-semibold text-foreground">{group.title}</h3>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {group.actions.map((action) => {
                  const fixed = FIXED_SHORTCUTS.filter((item) => item.action === action)
                  return (
                    <li key={action} className="px-3 py-0.5" data-shortcut={action}>
                      <div className="flex min-h-8 items-center gap-2">
                        <span className="min-w-0 flex-1 text-[12px]">{SHORTCUT_LABELS[action]}</span>
                        <kbd className={cn("rounded-md border border-border bg-background/60 px-1.5 py-0.5 font-sans text-[11px] font-medium tabular-nums", listening === action && "border-primary text-primary")} data-testid="shortcut-key">
                          {listening === action ? "Press keys…" : formatBinding(config[action])}
                        </kbd>
                        <button type="button" className={cn(toolButton, "w-[74px] text-foreground", listening === action && "bg-foreground/[0.06]")} aria-label={`Change: ${SHORTCUT_LABELS[action]}`} aria-pressed={listening === action}
                          onClick={() => { setMessage(null); setListening(listening === action ? null : action) }}>{listening === action ? "Cancel" : "Change"}</button>
                        <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-25 @4xl:size-8"
                          aria-label={`Reset: ${SHORTCUT_LABELS[action]}`} title="Back to the default" disabled={!changed(action)}
                          onClick={() => {
                            const conflict = findConflict(DEFAULT_SHORTCUTS[action], action, config)
                            if (conflict?.type === "configurable") { setMessage({ action, text: `The default, ${formatBinding(DEFAULT_SHORTCUTS[action])}, is now “${SHORTCUT_LABELS[conflict.action]}”. Change that one first.` }); return }
                            setShortcuts({ ...config, [action]: DEFAULT_SHORTCUTS[action] })
                            setMessage(null)
                          }}><RotateCcw className="size-3.5" aria-hidden="true" /></button>
                      </div>
                      {fixed.length > 0 && <p className="text-[11px] text-muted-foreground">Also {fixed.map((item) => item.bindings.map(formatBinding)[0]).join(", ")}</p>}
                      {message?.action === action && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400" role="alert" data-testid="shortcut-conflict">{message.text}</p>}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <button type="button" className={softButton} disabled={!anyChanged} onClick={() => { setShortcuts(DEFAULT_SHORTCUTS); setMessage(null); setListening(null) }}><RotateCcw className="size-3.5" aria-hidden="true" /> Reset all to defaults</button>
          <button type="button" className={cn(softButton, "bg-foreground px-4 text-background hover:bg-foreground/90")} onClick={onClose}>Done</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

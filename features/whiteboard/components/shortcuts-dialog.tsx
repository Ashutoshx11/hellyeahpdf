"use client"

import * as Dialog from "@radix-ui/react-dialog"
import { PiKeyboard, PiX } from "react-icons/pi"

import { contentClass, overlayClass } from "./live-dialog"

const GROUPS: { title: string; rows: [string, string[]][] }[] = [
  {
    title: "Tools",
    rows: [
      ["Select", ["V"]], ["Hand", ["H"]], ["Pen", ["P"]], ["Rectangle", ["R"]], ["Ellipse", ["O"]], ["Arrow", ["A"]],
      ["Line", ["L"]], ["Text", ["T"]], ["Sticky note", ["N"]], ["Eraser", ["E"]], ["Laser pointer", ["K"]],
    ],
  },
  {
    title: "Edit",
    rows: [
      ["Undo", ["Ctrl", "Z"]], ["Redo", ["Ctrl", "Shift", "Z"]], ["Select all", ["Ctrl", "A"]], ["Copy, cut, paste", ["Ctrl", "C / X / V"]],
      ["Duplicate", ["Ctrl", "D"]], ["Delete", ["Del"]], ["Nudge", ["←↑↓→"]], ["Nudge further", ["Shift", "←↑↓→"]],
      ["Keep shapes square, lines straight", ["Shift"]], ["Finish text", ["Esc"]],
    ],
  },
  {
    title: "View",
    rows: [
      ["Pan", ["Space", "drag"]], ["Zoom in, out", ["Ctrl", "+ / −"]], ["Zoom to 100%", ["Ctrl", "0"]], ["Fit everything", ["Shift", "1"]],
      ["This list", ["?"]],
    ],
  },
]

/** Every keyboard shortcut on one sheet; opened with ? or the keyboard button. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={`${contentClass} max-w-[560px]`} aria-describedby={undefined}>
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex items-center gap-2.5">
              <PiKeyboard className="size-[18px]" aria-hidden="true" />
              <Dialog.Title className="text-[15px] font-semibold tracking-tight">Keyboard shortcuts</Dialog.Title>
            </div>
            <Dialog.Close className="-mr-1 flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close">
              <PiX className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="grid max-h-[70vh] gap-x-8 gap-y-5 overflow-y-auto px-5 py-4 sm:grid-cols-2">
            {GROUPS.map((group) => (
              <section key={group.title} className={group.title === "Edit" ? "sm:row-span-2" : undefined}>
                <h3 className="mb-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{group.title}</h3>
                <dl className="space-y-0.5">
                  {group.rows.map(([label, keys]) => (
                    <div key={label} className="flex items-center justify-between gap-3 py-[3px] text-[12.5px]">
                      <dt className="text-foreground/85">{label}</dt>
                      <dd className="flex shrink-0 items-center gap-1">
                        {keys.map((key) => (
                          <kbd key={key} className="min-w-5 rounded-[5px] border border-border bg-foreground/[0.04] px-1.5 py-px text-center font-sans text-[11px] font-medium text-muted-foreground shadow-[0_1px_0_var(--border)]">{key}</kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

"use client"

import { Keyboard } from "lucide-react"

import { Dialog } from "./ui"

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

/** Every shortcut the editor knows, in groups. Keys are written for this computer (⌘ on a Mac, Ctrl elsewhere). */
function groups(mod: string) {
  return [
    {
      title: "Playback",
      items: [
        ["Play or pause", ["Space"]],
        ["Play backwards, stop, play forwards (again for 2× and 4×)", ["J", "K", "L"]],
        ["Previous or next frame", ["←", "→"]],
        ["Back or forward one second", ["Shift ←", "Shift →"]],
        ["Start or end", ["Home", "End"]],
      ],
    },
    {
      title: "Editing",
      items: [
        ["Add a title at the playhead", ["T"]],
        ["Add a zoom region at the playhead", ["Z"]],
        ["Split at the playhead", ["S"]],
        ["Delete the selection", ["Delete"]],
        ["Delete and close the gap", ["Shift Delete"]],
        ["Duplicate", [`${mod} D`]],
        ["Undo", [`${mod} Z`]],
        ["Redo", [`${mod} Shift Z`]],
        ["Deselect", ["Esc"]],
      ],
    },
    {
      title: "Timeline",
      items: [
        ["Zoom the timeline", [`${mod} scroll`]],
        ["Drag without snapping", ["Alt drag"]],
        ["Add a zoom region there", ["Double-click the Zoom lane"]],
        ["Aim the selected zoom (on the preview)", ["Arrows", "Shift arrows"]],
      ],
    },
    {
      title: "App",
      items: [
        ["Search", [`${mod} K`]],
        ["Show or hide the sidebar", [`${mod} B`]],
        ["These shortcuts", ["?"]],
      ],
    },
  ] as const
}

/** A list of the editor's keyboard shortcuts. They never fire while typing in a field. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const mod = isMac() ? "⌘" : "Ctrl"
  return (
    <Dialog title="Keyboard shortcuts" icon={<Keyboard />} closeLabel="Close shortcuts" onClose={onClose} testId="shortcuts-dialog" width="max-w-lg">
      <p className="text-[12px] leading-4 text-muted-foreground">Shortcuts don’t work while you type in a field.</p>
      {groups(mod).map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="mb-1.5 text-[12px] font-semibold text-foreground">{group.title}</h3>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {group.items.map(([label, keys]) => (
              <li key={label} className="flex min-h-9 items-center gap-3 px-3 py-1.5">
                <span className="min-w-0 flex-1 text-[12px]">{label}</span>
                <span className="flex shrink-0 flex-wrap justify-end gap-1">
                  {keys.map((key) => <kbd key={key} className="rounded-md border border-border bg-background/60 px-1.5 py-0.5 font-sans text-[11px] font-medium whitespace-nowrap tabular-nums">{key}</kbd>)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialog>
  )
}

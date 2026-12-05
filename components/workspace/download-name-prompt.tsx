"use client"

import * as React from "react"
import { FilePen } from "lucide-react"

import { namedFile, registerDownloadNamer, splitFileName } from "@/lib/document-runtime/exports/download-name"
import { ActionButton } from "@/components/ui/action-button"

type Request = { id: number; suggested: string; save: (fileName: string) => void }

let nextId = 0

/** Mounted once in the workspace shell. Shows the downloads waiting for a name one at a time. */
export function DownloadNamePrompt() {
  const [queue, setQueue] = React.useState<Request[]>([])
  const queueRef = React.useRef<Request[]>([])
  React.useEffect(() => { queueRef.current = queue })

  React.useEffect(() => {
    const unregister = registerDownloadNamer((suggested, save) => setQueue((current) => [...current, { id: nextId++, suggested, save }]))
    return () => {
      unregister()
      for (const request of queueRef.current) request.save(request.suggested)
    }
  }, [])

  const current = queue[0]
  if (!current) return null
  return <NameDialog key={current.id} request={current} onDone={() => setQueue((all) => all.filter((item) => item.id !== current.id))} />
}

function NameDialog({ request, onDone }: { request: Request; onDone: () => void }) {
  const { stem, extension } = splitFileName(request.suggested)
  const [typed, setTyped] = React.useState(stem)
  const titleId = React.useId()
  const input = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => input.current?.select(), [])

  function finish(fileName: string) {
    request.save(fileName)
    onDone()
  }

  return (
    <div className="palette-backdrop fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby={titleId}
      onKeyDown={(event) => { if (event.key === "Escape") finish(request.suggested) }}>
      <form
        className="palette-panel w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-xl"
        onSubmit={(event) => { event.preventDefault(); finish(namedFile(typed, request.suggested)) }}
      >
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><FilePen className="size-5" aria-hidden="true" /></span>
        <h2 id={titleId} className="mt-4 text-base font-semibold">Name your file</h2>
        <label className="mt-4 block">
          <span className="sr-only">File name</span>
          <span className="flex h-10 items-center gap-1 rounded-xl border border-border bg-background/40 px-3 focus-within:border-primary">
            <input
              ref={input}
              autoFocus
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
            <span className="shrink-0 text-sm text-muted-foreground">{extension}</span>
          </span>
        </label>
        <div className="mt-5 flex items-center justify-between gap-3">
          {/* Escape downloads too, under the suggested name, so say so rather than let it look like Cancel. */}
          <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={request.suggested}>
            <kbd className="mr-1 rounded-md border border-border bg-background/70 px-1 py-px font-sans text-[10px] text-foreground/80 shadow-xs">Esc</kbd>keeps {request.suggested}
          </span>
          <ActionButton size="md" type="submit">Download</ActionButton>
        </div>
      </form>
    </div>
  )
}

"use client"

import * as React from "react"
import * as Dialog from "@radix-ui/react-dialog"
import qrcode from "qrcode-generator"
import { PiCheck, PiCopy, PiUsersThree, PiX } from "react-icons/pi"

import { cn } from "@/lib/utils"

export type Person = { id: string; name: string; hue: number }
export type LiveState =
  | { phase: "off" }
  | { phase: "connecting" | "live"; code: string; link: string; role: "host" | "guest"; people: Person[] }

const contentClass = "fixed top-1/2 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-5 shadow-xl outline-none"
const button = (primary = false) => cn(
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
  primary ? "bg-foreground text-background hover:bg-foreground/90" : "border border-border bg-foreground/[0.03] text-foreground hover:bg-foreground/[0.07]",
)

function QrCode({ text }: { text: string }) {
  const { size, path } = React.useMemo(() => {
    const qr = qrcode(0, "M")
    qr.addData(text)
    qr.make()
    const count = qr.getModuleCount()
    let d = ""
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) d += `M${col + 2} ${row + 2}h1v1h-1z`
    return { size: count + 4, path: d }
  }, [text])
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="size-36 shrink-0 rounded-xl bg-white p-1" role="img" aria-label="QR code for the board link" shapeRendering="crispEdges">
      <path d={path} fill="#111" />
    </svg>
  )
}

export function personColor(hue: number) {
  return `hsl(${hue} 75% 55%)`
}

export function PeopleDots({ people, max = 4 }: { people: Person[]; max?: number }) {
  return (
    <span className="flex items-center -space-x-1.5">
      {people.slice(0, max).map((person) => (
        <span key={person.id} title={person.name} className="flex size-5 items-center justify-center rounded-full text-[9px] font-semibold text-white ring-2 ring-background" style={{ background: personColor(person.hue) }}>
          {person.name[0]}
        </span>
      ))}
      {people.length > max && <span className="flex size-5 items-center justify-center rounded-full bg-muted text-[9px] font-semibold ring-2 ring-background">+{people.length - max}</span>}
    </span>
  )
}

/** "Draw together": start a live board, show its link and code, see who's here, and leave. */
export function LiveDialog({ open, onOpenChange, state, onStart, onLeave }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: LiveState
  onStart: () => void
  onLeave: (keepCopy: boolean) => void
}) {
  const [copied, setCopied] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])
  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(what), () => setCopied(null))
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[3px]" />
        <Dialog.Content className={contentClass} aria-describedby="live-description">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl border border-border bg-foreground/[0.04]"><PiUsersThree className="size-4" aria-hidden="true" /></span>
              <Dialog.Title className="text-[15px] font-semibold tracking-tight">Draw together</Dialog.Title>
            </div>
            <Dialog.Close className="flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close">
              <PiX className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {state.phase === "off" ? (
            <>
              <p id="live-description" className="mt-3 text-[13px] leading-5 text-muted-foreground">
                Anyone with the link sees this board and can draw on it with you, live. The drawing goes straight between your browsers, encrypted; no server keeps a copy.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Dialog.Close className={button()}>Not now</Dialog.Close>
                <button type="button" className={button(true)} onClick={onStart}>Start live board</button>
              </div>
            </>
          ) : (
            <>
              <p id="live-description" className="mt-3 text-[13px] leading-5 text-muted-foreground">
                {state.phase === "connecting" ? "Connecting…" : state.people.length ? `${state.people.length + 1} people on this board.` : "Waiting for someone to join. Send them the link or the code."}
              </p>
              <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                <QrCode text={state.link} />
                <div className="flex w-full min-w-0 flex-col gap-2">
                  <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Code</span>
                  <span className="font-mono text-[15px] font-semibold tracking-wider" data-testid="live-code">{state.code}</span>
                  <button type="button" className={button()} onClick={() => copy(state.link, "link")}>
                    {copied === "link" ? <PiCheck className="size-4" aria-hidden="true" /> : <PiCopy className="size-4" aria-hidden="true" />}
                    {copied === "link" ? "Copied" : "Copy link"}
                  </button>
                  {state.people.length > 0 && (
                    <ul className="mt-1 flex flex-col gap-1.5" aria-label="People on this board">
                      {state.people.map((person) => (
                        <li key={person.id} className="flex items-center gap-2 text-[12px]">
                          <span className="size-2.5 rounded-full" style={{ background: personColor(person.hue) }} aria-hidden="true" />
                          {person.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                {state.role === "guest" && <button type="button" className={button()} onClick={() => onLeave(true)}>Leave and keep a copy</button>}
                <button type="button" className={button(state.role === "host")} onClick={() => onLeave(false)}>{state.role === "host" ? "Stop live board" : "Leave"}</button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Opening someone's board link asks first: their board replaces the view (yours is kept and comes back after). */
export function JoinDialog({ code, onJoin, onDecline }: { code: string | null; onJoin: () => void; onDecline: () => void }) {
  return (
    <Dialog.Root open={code !== null} onOpenChange={(open) => { if (!open) onDecline() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[3px]" />
        <Dialog.Content className={contentClass} aria-describedby="join-description">
          <Dialog.Title className="text-[15px] font-semibold tracking-tight">Join a live board?</Dialog.Title>
          <p id="join-description" className="mt-2 text-[13px] leading-5 text-muted-foreground">
            You’ll see their board and draw on it together. Your own board stays on this device, untouched, and comes back when you leave.
          </p>
          <p className="mt-3 font-mono text-[13px] font-semibold tracking-wider">{code}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={button()} onClick={onDecline}>Not now</button>
            <button type="button" className={button(true)} onClick={onJoin}>Join board</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

"use client"

import * as React from "react"
import * as Dialog from "@radix-ui/react-dialog"
import qrcode from "qrcode-generator"
import { PiCheck, PiCopy, PiCrosshair, PiLink, PiLockKey, PiShareFat, PiUsersThree, PiWifiHigh, PiX } from "react-icons/pi"

import { cn } from "@/lib/utils"

import { MAX_NAME, MAX_PEOPLE } from "../model/session"

export type Person = { id: string; name: string; hue: number }
export type LiveState =
  | { phase: "off" }
  | { phase: "connecting" | "live"; code: string; link: string; role: "host" | "guest"; people: Person[]; startedAt: number }

/** How long to wait for someone before explaining what might be in the way. */
export const LONELY_AFTER_MS = 20_000

export const overlayClass = "fixed inset-0 z-[120] bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"
export const contentClass = "fixed top-1/2 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
export const button = (variant: "primary" | "outline" | "ghost" = "outline") => cn(
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium whitespace-nowrap outline-none transition-[background-color,color,transform] focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] disabled:opacity-50",
  variant === "primary" && "bg-foreground text-background hover:bg-foreground/90",
  variant === "outline" && "border border-border bg-background text-foreground hover:bg-foreground/[0.05] dark:bg-foreground/[0.04]",
  variant === "ghost" && "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
)

export function personColor(hue: number) {
  return `hsl(${hue} 72% 52%)`
}

function Avatar({ person, size = "md" }: { person: Person; size?: "sm" | "md" }) {
  return (
    <span title={person.name} aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-card", size === "sm" ? "size-5 text-[9px]" : "size-7 text-[11px]")}
      style={{ background: personColor(person.hue) }}>
      {person.name[0]}
    </span>
  )
}

export function PeopleDots({ people, max = 4 }: { people: Person[]; max?: number }) {
  if (!people.length) return null
  return (
    <span className="flex items-center -space-x-1.5" aria-label={`${people.length} other ${people.length === 1 ? "person" : "people"} here`} role="img">
      {people.slice(0, max).map((person) => <Avatar key={person.id} person={person} size="sm" />)}
      {people.length > max && <span className="flex size-5 items-center justify-center rounded-full bg-muted text-[9px] font-semibold ring-2 ring-card">+{people.length - max}</span>}
    </span>
  )
}

function LiveDot({ connecting }: { connecting?: boolean }) {
  return (
    <span className="relative flex size-2 shrink-0" aria-hidden="true">
      {!connecting && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/60 motion-reduce:hidden" />}
      <span className={cn("relative size-2 rounded-full", connecting ? "bg-amber-500" : "bg-emerald-500")} />
    </span>
  )
}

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
    <svg viewBox={`0 0 ${size} ${size}`} className="size-[132px] shrink-0 rounded-xl bg-white p-1.5 ring-1 ring-black/5" role="img" aria-label="QR code for the board link" shapeRendering="crispEdges">
      <path d={path} fill="#111" />
    </svg>
  )
}

/** What others see on this person's pointer. Optional: without it they're shown as an animal. */
function NameField({ name, onName, id }: { name: string; onName: (name: string) => void; id: string }) {
  return (
    <div>
      <label htmlFor={id} className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Your name</label>
      <input id={id} value={name} maxLength={MAX_NAME} autoComplete="nickname" spellCheck={false} placeholder="Shown on your pointer"
        onChange={(event) => onName(event.target.value)}
        className="mt-1.5 h-9 w-full rounded-lg border border-border bg-foreground/[0.03] px-2.5 text-[13px] outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring" />
    </div>
  )
}

function useLonely(state: LiveState) {
  const waiting = state.phase !== "off" && state.people.length === 0
  const startedAt = state.phase === "off" ? 0 : state.startedAt
  const [lonely, setLonely] = React.useState(false)
  React.useEffect(() => {
    if (!waiting) return
    const timer = window.setTimeout(() => setLonely(true), Math.max(0, startedAt + LONELY_AFTER_MS - Date.now()))
    return () => { window.clearTimeout(timer); setLonely(false) }
  }, [waiting, startedAt])
  return waiting && lonely
}

/** What to check when nobody turns up: the same words for the person inviting and the one joining. */
function LonelyHint({ role }: { role: "host" | "guest" }) {
  return (
    <div className="flex gap-2.5 rounded-xl bg-amber-500/10 p-3 text-[12px] leading-[18px] text-foreground/85 ring-1 ring-inset ring-amber-500/25" role="status">
      <PiWifiHigh className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <p>
        {role === "host" ? "Nobody has joined yet. " : "Still looking for the board. "}
        Check the link is open on the other device{role === "guest" ? " and their board is still live" : ""}. On different networks, a VPN or strict office Wi-Fi can stop browsers reaching each other; the same Wi-Fi works best.
      </p>
    </div>
  )
}

/** "Draw together": start a live board, share its link, see who's here, and leave. */
export function LiveDialog({ open, onOpenChange, state, name, onName, canFind, onFind, onStart, onLeave }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: LiveState
  name: string
  onName: (name: string) => void
  /** Whether someone's pointer is on the board, so the view can jump to it. */
  canFind: (personId: string) => boolean
  onFind: (personId: string) => void
  onStart: () => void
  onLeave: (keepCopy: boolean) => void
}) {
  const [copied, setCopied] = React.useState<"link" | "code" | null>(null)
  React.useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])
  const copy = (text: string, what: "link" | "code") => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(what), () => setCopied(null))
  }
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"
  const lonely = useLonely(state)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={contentClass} aria-describedby="live-description">
          <div className="flex items-start justify-between gap-3 px-5 pt-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-foreground/[0.04]"><PiUsersThree className="size-[18px]" aria-hidden="true" /></span>
              <div className="min-w-0">
                <Dialog.Title className="text-[15px] leading-5 font-semibold tracking-tight">Draw together</Dialog.Title>
                {state.phase === "off" ? (
                  <p className="text-[12px] leading-4 text-muted-foreground">Up to {MAX_PEOPLE} people, live</p>
                ) : (
                  <p className="flex items-center gap-1.5 text-[12px] leading-4 text-muted-foreground" data-testid="live-status">
                    <LiveDot connecting={state.phase === "connecting"} />
                    {state.phase === "connecting" ? "Connecting…" : state.people.length ? `${state.people.length + 1} people on this board.` : "Live · waiting for someone to join"}
                  </p>
                )}
              </div>
            </div>
            <Dialog.Close className="-mt-1 -mr-1 flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close">
              <PiX className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          {state.phase === "off" ? (
            <>
              <div id="live-description" className="space-y-3 px-5 pt-4 pb-5">
                <p className="text-[13px] leading-5 text-muted-foreground">Invite people with a link. Everyone sees this board and can draw on it with you, with each other’s pointers on screen.</p>
                <ul className="space-y-2 text-[12px] leading-[18px] text-foreground/80">
                  <li className="flex gap-2.5"><PiLockKey className="mt-px size-4 shrink-0 text-muted-foreground" aria-hidden="true" />Encrypted and browser to browser. No server keeps a copy of the board.</li>
                  <li className="flex gap-2.5"><PiLink className="mt-px size-4 shrink-0 text-muted-foreground" aria-hidden="true" />Only people with the link can join. Stop anytime and the link stops working.</li>
                </ul>
                <div className="pt-1"><NameField id="live-name-start" name={name} onName={onName} /></div>
              </div>
              <div className="flex justify-end gap-2 border-t border-border bg-foreground/[0.02] px-5 py-3.5">
                <Dialog.Close className={button("ghost")}>Not now</Dialog.Close>
                <button type="button" className={button("primary")} onClick={onStart}>Start live board</button>
              </div>
            </>
          ) : (
            <>
              <div id="live-description" className="space-y-4 px-5 pt-4 pb-5">
                <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-stretch">
                  <QrCode text={state.link} />
                  <div className="flex w-full min-w-0 flex-col justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Invite link</span>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <input readOnly value={state.link} aria-label="Invite link" onFocus={(event) => event.currentTarget.select()}
                          className="h-9 min-w-0 flex-1 truncate rounded-lg border border-border bg-foreground/[0.03] px-2.5 text-[12px] text-foreground/80 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                        <button type="button" className={cn(button("primary"), "px-3")} onClick={() => copy(state.link, "link")}>
                          {copied === "link" ? <PiCheck className="size-4" aria-hidden="true" /> : <PiCopy className="size-4" aria-hidden="true" />}
                          {copied === "link" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Or type the code</span>
                      <button type="button" onClick={() => copy(state.code, "code")} title="Copy code"
                        className="mt-1 flex items-center gap-2 rounded-md font-mono text-[15px] font-semibold tracking-[0.08em] outline-none hover:text-foreground/80 focus-visible:ring-2 focus-visible:ring-ring">
                        <span data-testid="live-code">{state.code}</span>
                        {copied === "code" ? <PiCheck className="size-3.5 text-emerald-500" aria-label="Copied" /> : <PiCopy className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                      </button>
                    </div>
                    {canShare && (
                      <button type="button" className={cn(button(), "w-full sm:w-auto")} onClick={() => void navigator.share({ title: "Draw with me on HellYeah", url: state.link }).catch(() => undefined)}>
                        <PiShareFat className="size-4" aria-hidden="true" />Share…
                      </button>
                    )}
                  </div>
                </div>

                <NameField id="live-name" name={name} onName={onName} />

                <div>
                  <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">On this board</span>
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="People on this board">
                    <li className="flex items-center gap-1.5 rounded-full bg-foreground/[0.05] py-1 pr-2.5 pl-1 text-[12px]">
                      <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-[9px] font-semibold text-background" aria-hidden="true">{(name.trim()[0] ?? "Y").toUpperCase()}</span>
                      {name.trim() ? <>{name.trim()} <span className="text-muted-foreground">(you)</span></> : "You"}
                    </li>
                    {state.people.map((person) => {
                      const findable = canFind(person.id)
                      return (
                        <li key={person.id}>
                          <button type="button" disabled={!findable} onClick={() => onFind(person.id)}
                            title={findable ? `Go to ${person.name}` : `${person.name} isn’t pointing at the board right now`}
                            aria-label={findable ? `Go to ${person.name}` : person.name}
                            className="group flex items-center gap-1.5 rounded-full bg-foreground/[0.05] py-1 pr-2.5 pl-1 text-[12px] outline-none transition-colors enabled:hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
                            <Avatar person={person} size="sm" />{person.name}
                            {findable && <PiCrosshair className="size-3 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
                {lonely && <LonelyHint role={state.role} />}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-foreground/[0.02] px-5 py-3.5">
                {state.role === "guest" && <button type="button" className={button("ghost")} onClick={() => onLeave(true)}>Leave and keep a copy</button>}
                <button type="button" className={button("outline")} onClick={() => onLeave(false)}>{state.role === "host" ? "Stop live board" : "Leave"}</button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** On the board while it's live: who's here, and a way to invite more. */
export function LivePill({ state, onOpen }: { state: LiveState; onOpen: () => void }) {
  const lonely = useLonely(state)
  if (state.phase === "off") return null
  const label = state.phase === "connecting" ? "Connecting…" : state.people.length ? `${state.people.length + 1} here` : lonely ? "No one yet" : "Waiting for others"
  return (
    // Narrow screens: bottom-right, clear of the style panel and the toolbar. Wider: top centre.
    <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex justify-center @2xl:right-auto @2xl:bottom-auto @2xl:top-3 @2xl:left-1/2 @2xl:-translate-x-1/2">
      <button type="button" onClick={onOpen} data-testid="live-pill"
        className="pointer-events-auto flex h-9 items-center gap-2 whitespace-nowrap rounded-full border border-border/70 bg-popover/90 pr-1 pl-3 text-[12px] font-medium shadow-lg backdrop-blur-md outline-none transition-colors hover:bg-popover focus-visible:ring-2 focus-visible:ring-ring">
        <LiveDot connecting={state.phase === "connecting"} />
        <span>Live<span className="hidden @2xl:inline">{state.role === "guest" ? " board" : ""}</span></span>
        <span className="text-muted-foreground">· {label}</span>
        <PeopleDots people={state.people} max={3} />
        <span className="ml-0.5 rounded-full bg-foreground px-2.5 py-1 text-[11px] font-semibold text-background">Invite</span>
      </button>
    </div>
  )
}

/** Opening someone's board link asks first: their board replaces the view (yours is kept and comes back after). */
export function JoinDialog({ code, name, onName, onJoin, onDecline }: { code: string | null; name: string; onName: (name: string) => void; onJoin: () => void; onDecline: () => void }) {
  return (
    <Dialog.Root open={code !== null} onOpenChange={(open) => { if (!open) onDecline() }}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={contentClass} aria-describedby="join-description">
          <div className="px-5 pt-5 pb-5">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-foreground/[0.04]"><PiUsersThree className="size-[18px]" aria-hidden="true" /></span>
              <div>
                <Dialog.Title className="text-[15px] leading-5 font-semibold tracking-tight">Join a live board?</Dialog.Title>
                <p className="font-mono text-[12px] leading-4 tracking-[0.08em] text-muted-foreground">{code}</p>
              </div>
            </div>
            <p id="join-description" className="mt-4 text-[13px] leading-5 text-muted-foreground">
              You’ll see their board and draw on it together. Your own board stays on this device, untouched, and comes back when you leave.
            </p>
            <form className="mt-4" onSubmit={(event) => { event.preventDefault(); onJoin() }}>
              <NameField id="join-name" name={name} onName={onName} />
            </form>
          </div>
          <div className="flex justify-end gap-2 border-t border-border bg-foreground/[0.02] px-5 py-3.5">
            <button type="button" className={button("ghost")} onClick={onDecline}>Not now</button>
            <button type="button" className={button("primary")} onClick={onJoin}>Join board</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

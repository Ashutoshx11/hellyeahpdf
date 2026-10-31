"use client"

import * as React from "react"
import { KeyRound, LockKeyhole } from "lucide-react"

import type { AskPassword } from "@/lib/document-runtime/jobs/unlock-sources"

type Pending = { fileName: string; retry: boolean; resolve: (password: string | null) => void }

/**
 * A promise-based password dialog for locked PDFs: `ask(fileName, retry)` resolves with the typed
 * password, or null when the user skips the file. Nothing typed here is stored.
 */
export function usePasswordPrompt(): { ask: AskPassword; dialog: React.ReactNode } {
  const [pending, setPending] = React.useState<Pending | null>(null)
  const pendingRef = React.useRef<Pending | null>(null)

  React.useEffect(() => () => pendingRef.current?.resolve(null), [])

  const ask = React.useCallback<AskPassword>((fileName, retry) => new Promise((resolve) => {
    const next = { fileName, retry, resolve }
    pendingRef.current = next
    setPending(next)
  }), [])

  const finish = React.useCallback((password: string | null) => {
    pendingRef.current?.resolve(password)
    pendingRef.current = null
    setPending(null)
  }, [])

  return { ask, dialog: pending ? <PasswordDialog key={`${pending.fileName}-${pending.retry}`} pending={pending} onFinish={finish} /> : null }
}

function PasswordDialog({ pending, onFinish }: { pending: Pending; onFinish: (password: string | null) => void }) {
  const [password, setPassword] = React.useState("")
  const titleId = React.useId()

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby={titleId}
      onKeyDown={(event) => { if (event.key === "Escape") onFinish(null) }}>
      <form
        className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-xl"
        onSubmit={(event) => { event.preventDefault(); if (password) onFinish(password) }}
      >
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><LockKeyhole className="size-5" aria-hidden="true" /></span>
        <h2 id={titleId} className="mt-4 text-base font-semibold">Enter the password</h2>
        <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">“{pending.fileName}” is password-protected.</p>
        <label className="mt-4 block">
          <span className="sr-only">PDF password</span>
          <span className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background/40 px-3 focus-within:border-primary">
            <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={pending.retry}
              aria-describedby={pending.retry ? `${titleId}-error` : undefined}
              placeholder="PDF password"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </span>
        </label>
        {pending.retry && <p id={`${titleId}-error`} role="alert" className="mt-2 text-[11px] text-destructive">That password didn’t work. Check it and try again.</p>}
        <p className="mt-3 text-[10px] leading-4 text-muted-foreground">Used only on this device to open the file. It isn’t saved or sent anywhere.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => onFinish(null)} className="h-9 rounded-xl border border-border px-3 text-xs font-medium hover:bg-accent">Skip this file</button>
          <button type="submit" disabled={!password} className="h-9 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40">Unlock</button>
        </div>
      </form>
    </div>
  )
}

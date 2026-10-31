"use client"

import * as React from "react"
import { CloudOff, RefreshCw } from "lucide-react"

const FLAG = "hell-yeah-pdf-offline"
const SCRIPT = "/sw.js"

export type OfflineState =
  | { kind: "unavailable"; reason: string }
  | { kind: "off" }
  | { kind: "saving"; done: number; total: number }
  | { kind: "ready" }
  | { kind: "update" }
  | { kind: "failed" }

function readFlag() {
  try { return window.localStorage.getItem(FLAG) === "on" } catch { return false }
}

function writeFlag(on: boolean) {
  try { window.localStorage.setItem(FLAG, on ? "on" : "off") } catch { /* private mode: setting lasts this visit */ }
}

function stateOf(registration: ServiceWorkerRegistration): OfflineState {
  // A waiting worker next to an active one is a newer build the user hasn't switched to yet.
  if (registration.waiting && registration.active) return { kind: "update" }
  if (registration.installing || registration.waiting) return { kind: "saving", done: 0, total: 0 }
  return registration.active ? { kind: "ready" } : { kind: "off" }
}

const noSubscription = () => () => {}

function unavailableReason() {
  if (!("serviceWorker" in navigator)) return "Not supported in this browser."
  if (process.env.NODE_ENV !== "production") return "Available in production builds."
  return null
}

/** Opt-in offline support: saves one complete build (~30 MB, mostly the PDF editor engine) with a service worker. */
export function useOfflineSupport() {
  // Read on the client only; the server snapshot keeps hydration stable.
  const unavailable = React.useSyncExternalStore(noSubscription, unavailableReason, () => "Checking…")
  const [registered, setState] = React.useState<OfflineState>({ kind: "off" })
  const state: OfflineState = unavailable ? { kind: "unavailable", reason: unavailable } : registered
  const registrationRef = React.useRef<ServiceWorkerRegistration | null>(null)

  const watch = React.useCallback((registration: ServiceWorkerRegistration) => {
    registrationRef.current = registration
    setState(stateOf(registration))
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing
      worker?.addEventListener("statechange", () => setState(stateOf(registration)))
      setState(stateOf(registration))
    })
  }, [])

  const register = React.useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker.register(SCRIPT, { scope: "/", updateViaCache: "none" })
      watch(registration)
      void registration.update().catch(() => {})
    } catch {
      setState({ kind: "failed" })
    }
  }, [watch])

  React.useEffect(() => {
    if (unavailable) return
    const channel = new BroadcastChannel("hyp-offline")
    channel.onmessage = ({ data }) => {
      if (data?.type === "progress") setState((current) => current.kind === "ready" || current.kind === "update" ? current : { kind: "saving", done: data.done, total: data.total })
      if (data?.type === "failed") setState({ kind: "failed" })
      if (data?.type === "ready" && registrationRef.current) setState(stateOf(registrationRef.current))
    }
    // Re-register after the first paint so an opted-in browser picks up new builds.
    const timer = window.setTimeout(() => { if (readFlag()) void register() }, 0)
    return () => { window.clearTimeout(timer); channel.close() }
  }, [register, unavailable])

  const enable = React.useCallback(() => {
    writeFlag(true)
    setState({ kind: "saving", done: 0, total: 0 })
    void register()
  }, [register])

  const disable = React.useCallback(async () => {
    writeFlag(false)
    registrationRef.current = null
    for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister()
    for (const name of await caches.keys()) if (name.startsWith("hyp-")) await caches.delete(name)
    setState({ kind: "off" })
  }, [])

  const applyUpdate = React.useCallback(() => {
    const waiting = registrationRef.current?.waiting
    if (!waiting) return
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true })
    waiting.postMessage({ type: "update" })
  }, [])

  return { state, enable, disable, applyUpdate, retry: enable }
}

export function OfflineSetting() {
  const { state, enable, disable, applyUpdate, retry } = useOfflineSupport()
  const on = state.kind === "saving" || state.kind === "ready" || state.kind === "update" || state.kind === "failed"
  const percent = state.kind === "saving" && state.total ? Math.round((state.done / state.total) * 100) : null

  return (
    <div className="mt-1 rounded-lg px-1.5 py-1.5">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={state.kind === "unavailable"}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (on) void disable(); else enable() }}
        className="flex h-6 w-full items-center gap-2 text-left text-[13px] disabled:opacity-50"
      >
        <CloudOff className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1">Offline use</span>
        <span className={`relative h-5 w-9 rounded-full border transition-colors ${on ? "border-transparent bg-foreground" : "border-border bg-muted"}`} aria-hidden="true">
          <span className={`absolute top-0.5 size-4 rounded-full shadow-sm transition-[left,background-color] ${on ? "left-[17px] bg-background" : "left-0.5 bg-foreground"}`} />
        </span>
      </button>
      <p className="mt-1 pl-6 text-[11px] leading-4 text-muted-foreground" role="status" aria-live="polite" data-offline-state={state.kind}>
        {state.kind === "unavailable" && state.reason}
        {state.kind === "off" && "Saves the app (about 30 MB, including the PDF editor) so every tool works without internet."}
        {state.kind === "saving" && `Saving for offline…${percent === null ? "" : ` ${percent}%`}`}
        {state.kind === "ready" && "Available offline."}
        {state.kind === "failed" && "Couldn’t save everything for offline use. "}
        {state.kind === "update" && "A new version is saved. "}
        {state.kind === "failed" && <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); retry() }} className="font-medium text-foreground underline">Retry</button>}
        {state.kind === "update" && (
          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); applyUpdate() }} className="inline-flex items-center gap-1 font-medium text-foreground underline">
            <RefreshCw className="size-3" aria-hidden="true" /> Reload to update
          </button>
        )}
      </p>
    </div>
  )
}

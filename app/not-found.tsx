import type { Metadata } from "next"
import Link from "next/link"
import { PiCompass } from "react-icons/pi"

import { BRAND } from "@/lib/registry"

export const metadata: Metadata = { title: "Page not found" }

/** Any URL the app doesn't have: in the app's own theme, with a way back, and no studio's art. */
export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-background px-6 text-center text-foreground">
      <span className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground">
        <PiCompass className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-6 text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">This page doesn’t exist</h1>
      <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">The link may be old or mistyped. Every tool in {BRAND.name} is one search away from Home.</p>
      <Link href="/dashboard" className="mt-6 rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-accent">Go to Home</Link>
    </main>
  )
}

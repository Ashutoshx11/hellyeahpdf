import type { Metadata } from "next"
import Link from "next/link"
import { PiArrowRight, PiCompass } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { BRAND, studios } from "@/lib/registry"

export const metadata: Metadata = { title: "Page not found" }

const linkClassName = "outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Any URL the app doesn't have: in the app's own theme, with a way home and a way into every studio. */
export default function NotFound() {
  const live = studios.filter((studio) => studio.status === "available")
  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-background px-4 py-16 text-center text-foreground sm:px-6">
      <span className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm">
        <PiCompass className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-6 text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em]">This page doesn’t exist</h1>
      <p className="mt-3 max-w-sm text-[13px] leading-6 text-muted-foreground">
        The link may be old or mistyped. Every tool in {BRAND.name} is one search away: open Home and press <kbd className="rounded border border-border bg-card px-1 font-sans text-[11px] text-foreground">Ctrl K</kbd>.
      </p>
      <Link href="/dashboard" className={`mt-6 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 ${linkClassName}`}>
        Go to Home <PiArrowRight className="size-3.5" aria-hidden="true" />
      </Link>

      <nav aria-label="Studios" className="mt-14 w-full max-w-2xl">
        <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">Or open a studio</p>
        <ul className="mt-4 grid grid-cols-1 gap-2 text-left min-[480px]:grid-cols-2 sm:grid-cols-4">
          {live.map((studio) => (
            <li key={studio.id}>
              <Link href={studio.route} className={`flex h-11 items-center gap-2.5 rounded-xl border border-border bg-card/60 px-3 text-[13px] font-medium transition-colors hover:border-foreground/20 hover:bg-card sm:h-10 ${linkClassName}`}>
                <RegistryIcon name={studio.icon} className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{studio.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  )
}

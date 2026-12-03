import type * as React from "react"
import Link from "next/link"

/** The width and padding every list page shares with the tool pages. */
export function PageContainer({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">{children}</div>
}

/** Eyebrow, big title and description over a hairline, as on every tool page. */
export function PageHeader({ eyebrow, title, description, children }: { eyebrow: React.ReactNode; title: string; description: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{eyebrow}</p>
        <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{title}</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      {children}
    </header>
  )
}

/** "SCAN & WORKFLOW ─────── 3 tools": the heading over each group of cards. */
export function SectionHeading({ id, title, href, count, note }: { id: string; title: string; href?: string; count: number; note?: string }) {
  return (
    <div className="mb-5 flex items-center gap-4">
      <h2 id={id} className="shrink-0 text-[12px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        {href ? <Link href={href} className="hover:text-foreground">{title}</Link> : title}
      </h2>
      <div className="h-px min-w-6 flex-1 bg-border/40" />
      <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">{note ?? `${count} ${count === 1 ? "tool" : "tools"}`}</span>
    </div>
  )
}

/** The grid tool cards sit in, the same on every page. Columns follow the page's width, not the screen's. */
export const toolGridClassName = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5"

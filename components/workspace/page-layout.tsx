import type * as React from "react"
import Link from "next/link"
import { ArrowRight, LockKeyhole } from "lucide-react"

import { cn } from "@/lib/utils"

/** The width and padding every list page shares with the tool pages. */
export function PageContainer({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">{children}</div>
}

/**
 * Eyebrow, big title and description over a hairline, as on every tool page. `layout="container"` lines the
 * title and its side note up by the width the page really has (the sidebar can take a lot of it), and needs
 * an `@container` parent, which `ToolPage` gives it.
 */
export function PageHeader({ eyebrow, title, description, children, layout = "viewport" }: { eyebrow: React.ReactNode; title: string; description: React.ReactNode; children?: React.ReactNode; layout?: "viewport" | "container" }) {
  return (
    <header className={cn("flex flex-col gap-5 border-b border-border pb-8", layout === "container" ? "@2xl:flex-row @2xl:items-end @2xl:justify-between" : "sm:flex-row sm:items-end sm:justify-between")}>
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{eyebrow}</p>
        <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{title}</h1>
        <p className="mt-3 max-w-xl text-[14px] leading-6 text-muted-foreground">{description}</p>
      </div>
      {children}
    </header>
  )
}

/** The small "Files stay on this device" pill beside a tool's title. */
export function PrivacyNote({ children = "Files stay on this device", icon: Icon = LockKeyhole }: { children?: React.ReactNode; icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }> }) {
  return (
    <span className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
      <Icon className="size-3.5 text-primary" aria-hidden="true" /> {children}
    </span>
  )
}

/**
 * The frame every tool page shares: the page header at the same place and width on every tool, then the
 * tool itself. `wide` lets a workspace (an editor, a preview beside a list) use more of a big screen below the
 * header; the header never moves. The tool's content is laid out by its container (`@container`), not the
 * window, because the sidebar can take a lot of the window.
 */
export function ToolPage({ eyebrow, title, description, privacy, header, wide = false, className, children }: {
  eyebrow: React.ReactNode
  title: string
  description: React.ReactNode
  /** The side note; a string is shown in the privacy pill. */
  privacy?: React.ReactNode
  /** Anything else for the header's side, used instead of `privacy`. */
  header?: React.ReactNode
  wide?: boolean
  /** Classes for the content area under the header. */
  className?: string
  children: React.ReactNode
}) {
  const side = header ?? (typeof privacy === "string" || privacy === undefined ? <PrivacyNote>{privacy}</PrivacyNote> : privacy)
  return (
    <div className="@container flex min-h-full w-full flex-col px-5 py-10 sm:px-7 md:py-16">
      <div className="mx-auto w-full max-w-[1124px]">
        <PageHeader layout="container" eyebrow={eyebrow} title={title} description={description}>{side}</PageHeader>
      </div>
      <div className={cn("mx-auto w-full", wide ? "max-w-[1384px]" : "max-w-[1124px]", className)}>{children}</div>
    </div>
  )
}

/** The settings card at the right of a tool. */
export function InspectorPanel({ className, children, ...props }: React.ComponentProps<"aside">) {
  return <aside className={cn("h-fit min-w-0 rounded-3xl border border-border bg-card/70 p-5 shadow-sm", className)} {...props}>{children}</aside>
}

/** Icon, eyebrow, title and a short note: the one heading every settings card starts with. */
export function InspectorHeader({ icon, eyebrow, title, description, id }: { icon?: React.ReactNode; eyebrow?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; id?: string }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        {icon && <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary [&_svg]:size-5">{icon}</span>}
        <div className="min-w-0">
          {eyebrow && <p className="truncate text-[11px] font-medium tracking-[0.08em] text-primary uppercase">{eyebrow}</p>}
          <h2 id={id} className="text-base leading-6 font-semibold text-foreground">{title}</h2>
        </div>
      </div>
      {description && <p className="mt-3 text-[12px] leading-5 text-muted-foreground">{description}</p>}
    </div>
  )
}

/** "SCAN & WORKFLOW ─────── 3 tools": the heading over each group of cards. */
export function SectionHeading({ id, title, href, count, note }: { id: string; title: string; href?: string; count: number; note?: string }) {
  return (
    <div className="mb-5 flex items-center gap-4">
      <h2 id={id} className="shrink-0 text-[12px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        {href ? <Link href={href} className="group/heading -my-2.5 inline-flex items-center gap-1 rounded-md py-2.5 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{title}<ArrowRight className="size-3 -translate-x-1 opacity-0 transition-[opacity,transform] duration-200 group-hover/heading:translate-x-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100" aria-hidden="true" /></Link> : title}
      </h2>
      <div className="h-px min-w-6 flex-1 bg-border/40" />
      <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">{note ?? `${count} ${count === 1 ? "tool" : "tools"}`}</span>
    </div>
  )
}

/** The grid tool cards sit in, the same on every page. Columns follow the page's width, not the screen's. */
export const toolGridClassName = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3.5"

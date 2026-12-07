import type * as React from "react"
import Link from "next/link"
import { PiArrowUpRight, PiBug, PiGitPullRequest, PiGithubLogo, PiHeart, PiMegaphone, PiNotebook, PiShieldCheck, PiStack } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { PageContainer, PageHeader, SectionHeading } from "@/components/workspace/page-layout"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { studios, studioTools } from "@/lib/registry"

import { CONTENT, CREDITS, hasContent, LICENCE, PLACEHOLDER, REPO_FILES, SOURCE } from "../model/pages"

type NotYet = {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>
  title: string
  body: string
  /** Only links that exist today. */
  actions: Array<{ label: string; href: string }>
  /** Real ways to help or read on, shown as cards under the notice. */
  more?: { heading: string; note: string; items: Array<{ icon: NotYet["icon"]; title: string; body: string; href: string }> }
}

/** What each page says until it has real copy in model/pages.ts. Nothing here is invented: every link exists. */
const NOT_YET: Record<keyof typeof CONTENT, NotYet> = {
  "/technical-blog": {
    icon: PiNotebook,
    title: "No posts yet",
    body: "Engineering notes will be published here. Until then, the most complete record of how HellYeah works is its source code and its commit history.",
    actions: [{ label: "Read the source", href: SOURCE.href }, { label: "Commit history", href: REPO_FILES.commits }],
    more: {
      heading: "Read in the meantime",
      note: "In the app",
      items: [
        { icon: PiShieldCheck, title: "How files stay on your device", body: "What runs in this tab, what uses the network, and why nothing is uploaded.", href: "/about" },
        { icon: PiStack, title: "The open-source engines", body: "pdf.js, pdf-lib, qpdf, PDFium, LibreOffice and the other projects every tool is built on.", href: "/about#credits-heading" },
      ],
    },
  },
  "/sponsor": {
    icon: PiMegaphone,
    title: "Sponsored slots aren’t open yet",
    body: "There are no sponsors today, and nothing in the app is paid placement. When sponsored slots open, what they include and how to book one will be written here.",
    actions: [{ label: "Contact the maintainers on GitHub", href: REPO_FILES.issues }],
  },
  "/donate": {
    icon: PiHeart,
    title: "Donations aren’t set up yet",
    body: "There’s no way to give money to the project yet. When there is, it will be listed here. Every tool stays free either way.",
    actions: [],
    more: {
      heading: "Other ways to help",
      note: "Free",
      items: [
        { icon: PiGithubLogo, title: "Star the repository", body: "It helps other people find the project.", href: SOURCE.href },
        { icon: PiBug, title: "Report a bug or an idea", body: "Tell the maintainers what broke, or what you wish a tool could do.", href: REPO_FILES.issues },
        { icon: PiGitPullRequest, title: "Contribute", body: "How to run the app locally, the code layout and the house rules.", href: REPO_FILES.contributing },
      ],
    },
  },
}

const isExternal = (href: string) => href.startsWith("http")

function NotYetState({ state }: { state: NotYet }) {
  const Icon = state.icon
  return (
    <>
      <section className="placeholder-panel mt-12 flex flex-col items-center rounded-3xl px-6 py-14 text-center" aria-labelledby="not-yet-heading">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm"><Icon className="size-5" aria-hidden="true" /></span>
        <h2 id="not-yet-heading" className="mt-5 text-[15px]/[22px] font-medium text-foreground">{state.title}</h2>
        <p className="mt-2 max-w-md text-[13px] leading-6 text-muted-foreground">{state.body}</p>
        {state.actions.length > 0 && (
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {state.actions.map((action) => <ExternalLink key={action.href} href={action.href}>{action.label}</ExternalLink>)}
          </div>
        )}
      </section>
      {state.more && (
        <section className="mt-14" aria-labelledby="more-heading">
          <SectionHeading id="more-heading" title={state.more.heading} count={0} note={state.more.note} />
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3">
            {state.more.items.map((item) => {
              const ItemIcon = item.icon
              const body = (
                <>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60 text-foreground"><ItemIcon className="size-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-[13px] font-medium text-foreground">{item.title}{isExternal(item.href) && <PiArrowUpRight className="size-3 text-muted-foreground" aria-hidden="true" />}</span>
                    <span className="mt-0.5 block text-[12px] leading-5 text-muted-foreground">{item.body}</span>
                  </span>
                </>
              )
              const className = "flex h-full items-start gap-3 rounded-xl border border-border bg-card/60 p-4 outline-none transition-colors hover:border-foreground/20 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              return (
                <li key={item.title}>
                  {isExternal(item.href)
                    ? <a href={item.href} target="_blank" rel="noreferrer" className={className}>{body}</a>
                    : <Link href={item.href} className={className}>{body}</Link>}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}

export function ContentPage({ route }: { route: WorkspaceRoute }) {
  if (route.path === "/about") return <AboutPage route={route} />
  const key = route.path as keyof typeof CONTENT
  const page = CONTENT[key]
  return (
    <PageContainer>
      <PageHeader eyebrow={route.section} title={route.title} description={page.intro ?? route.description} />
      {hasContent(page) ? (
        <div className="mt-12 max-w-2xl space-y-10">
          {page.sections.filter((section) => section.body !== PLACEHOLDER || section.links?.some((link) => link.href !== PLACEHOLDER)).map((section) => (
            <section key={section.heading} aria-labelledby={`section-${section.heading}`}>
              <h2 id={`section-${section.heading}`} className="text-[15px] font-semibold text-foreground">{section.heading}</h2>
              {section.body && <p className="mt-2 text-[13px] leading-6 text-muted-foreground">{section.body}</p>}
              {section.links?.some((link) => link.href) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {section.links.filter((link): link is { label: string; href: string } => Boolean(link.href)).map((link) => <ExternalLink key={link.label} href={link.href}>{link.label}</ExternalLink>)}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <NotYetState state={NOT_YET[key]} />
      )}
    </PageContainer>
  )
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const className = "inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card/60 px-3 text-[12px] font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
  if (!isExternal(href)) return <Link href={href} className={className}>{children}</Link>
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children} <PiArrowUpRight className="size-3" aria-hidden="true" />
    </a>
  )
}

/** About: only what the app and the repo can back up — what it is, privacy, the studios, the licence and credits. */
function AboutPage({ route }: { route: WorkspaceRoute }) {
  return (
    <PageContainer>
      <PageHeader
        eyebrow={route.section}
        title={route.title}
        description="A free, open-source creative studio that runs in your browser: documents, photos, video, audio, design, product demos and workflows, in one place."
      />

      <div className="mt-12 space-y-14">
        <section aria-labelledby="privacy-heading">
          <SectionHeading id="privacy-heading" title="Your files stay on this device" count={0} note="Privacy" />
          <div className="max-w-2xl space-y-3 text-[13px] leading-6 text-muted-foreground">
            <p>Every tool processes files inside this browser tab, mostly in Web Workers and WebAssembly. Your files are never uploaded to a server.</p>
            <p>P2P File Share sends files straight from one browser to another over an encrypted WebRTC connection. Relays only pass the connection offers between devices; the files never go through them.</p>
            <p>The network is only used to load the site and its engine files, for one-time model downloads, and for Vercel Analytics on the live site.</p>
          </div>
        </section>

        <section aria-labelledby="studios-heading">
          <SectionHeading id="studios-heading" title="Studios" count={0} note={`${studios.length} studios`} />
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3">
            {studios.map((studio) => {
              const working = studioTools(studio.id).length
              return (
                <li key={studio.id}>
                  <Link href={studio.route} className="group flex h-full items-start gap-3 rounded-xl border border-border bg-card/60 p-4 transition-colors hover:border-foreground/20 hover:bg-card">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60 text-foreground">
                      <RegistryIcon name={studio.icon} className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-foreground">{studio.name}</span>
                      <span className="mt-0.5 block text-[12px] leading-5 text-muted-foreground">{studio.tagline}</span>
                      <span className="mt-1.5 block text-[11px] text-muted-foreground tabular-nums">{working ? `${working} working tool${working === 1 ? "" : "s"}` : "Planned"}</span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="source-heading">
          <SectionHeading id="source-heading" title="Open source" count={0} note={LICENCE.short} />
          <p className="max-w-2xl text-[13px] leading-6 text-muted-foreground">
            HellYeah is free software under the {LICENCE.name}. You can read, run, change and share its source code.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <ExternalLink href={SOURCE.href}>{SOURCE.label}</ExternalLink>
            <ExternalLink href={LICENCE.href}>{LICENCE.short} licence</ExternalLink>
          </div>
        </section>

        <section aria-labelledby="credits-heading">
          <SectionHeading id="credits-heading" title="Open-source engines" count={0} note={`${CREDITS.length} projects`} />
          <p className="max-w-2xl text-[13px] leading-6 text-muted-foreground">Every tool runs in your browser on these projects. Thank you to their authors.</p>
          <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card/40">
            {CREDITS.map((credit) => (
              <li key={credit.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-[12px]">
                <a href={credit.href} target="_blank" rel="noreferrer" className="font-medium text-foreground hover:underline">{credit.name}</a>
                <span className="text-muted-foreground">{credit.use}</span>
                <span className="ml-auto text-[11px] text-muted-foreground">{credit.license}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </PageContainer>
  )
}

import type * as React from "react"
import Link from "next/link"
import { PiArrowUpRight } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { PageContainer, PageHeader, SectionHeading } from "@/components/workspace/page-layout"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { studios, studioTools } from "@/lib/registry"

import { CONTENT, CREDITS, LICENCE, SOURCE } from "../model/pages"

function Pending({ what }: { what: string }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground" data-placeholder>{what} coming soon.</p>
}

export function ContentPage({ route }: { route: WorkspaceRoute }) {
  if (route.path === "/about") return <AboutPage route={route} />
  const page = CONTENT[route.path as keyof typeof CONTENT]
  return (
    <div className="mx-auto min-h-full w-full max-w-[860px] px-5 py-10 sm:px-7 md:py-16">
      <header className="border-b border-border pb-8">
        <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
        <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
        <div className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">{page.intro ?? <Pending what="Introduction" />}</div>
      </header>

      <div className="mt-8 space-y-8">
        {route.path === "/technical-blog" && !page.sections.length && <Pending what="The first post is" />}
        {page.sections.map((section) => (
          <section key={section.heading} aria-labelledby={`section-${section.heading}`}>
            <h2 id={`section-${section.heading}`} className="text-base font-semibold">{section.heading}</h2>
            <div className="mt-2 text-sm leading-6 text-muted-foreground">{section.body ?? <Pending what="This section is" />}</div>
            {section.links && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {section.links.map((link) => link.href ? (
                  <li key={link.label}><a href={link.href} target={link.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent">{link.label} <PiArrowUpRight className="size-3" aria-hidden="true" /></a></li>
                ) : (
                  <li key={link.label} className="rounded-full border border-dashed border-border px-3 py-1.5 text-xs text-muted-foreground" data-placeholder>{link.label}: link coming soon</li>
                ))}
              </ul>
            )}
          </section>
        ))}

      </div>
    </div>
  )
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card/60 px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-accent">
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
        description="A free, open-source creative workspace that runs in your browser: tools for PDFs, images, video, audio, product demos and workflows, in one place."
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

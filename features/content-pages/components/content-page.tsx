import { PiArrowUpRight } from "react-icons/pi"

import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

import { CONTENT, CREDITS } from "../model/pages"

function Pending({ what }: { what: string }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground" data-placeholder>{what} coming soon.</p>
}

export function ContentPage({ route }: { route: WorkspaceRoute }) {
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

        {route.path === "/about" && (
          <section aria-labelledby="credits-heading">
            <h2 id="credits-heading" className="text-base font-semibold">Open-source engines</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Every tool runs in your browser on these projects. Thank you to their authors.</p>
            <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
              {CREDITS.map((credit) => (
                <li key={credit.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-xs">
                  <a href={credit.href} target="_blank" rel="noreferrer" className="font-medium hover:underline">{credit.name}</a>
                  <span className="text-muted-foreground">{credit.use}</span>
                  <span className="ml-auto text-muted-foreground">{credit.license}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

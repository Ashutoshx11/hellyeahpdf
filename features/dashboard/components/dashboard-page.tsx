"use client"

import * as React from "react"
import Link from "next/link"
import { isPlannedPath } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { StudioScenicBackground } from "./graphics/studio-scenic-background"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { ToolCardGraphic } from "@/components/graphics/tool-cards/tool-card-graphics"
import { ToolCard } from "@/components/registry/tool-card"
import { homeSections, homeTools } from "../model/home-tools"
import { toolGridClassName } from "@/components/workspace/page-layout"
import type { IconType } from "react-icons"
import {
  PiArrowsInSimple,
  PiArrowUpRight,
  PiFiles,
  PiFileText,
  PiMagnifyingGlass,
  PiMonitorPlay,
  PiPaintBrush,
  PiPencilSimpleLine,
  PiSelectionBackground,
  PiVideoCamera,
} from "react-icons/pi"

function SoonTag({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-medium", inverted
      ? "border-white/20 text-neutral-300"
      : "border-black/10 text-neutral-500 dark:border-white/10 dark:text-neutral-400")}>
      Soon
    </span>
  )
}

// The featured (first) card is always a tool that works today; unbuilt ones show a "Soon" tag.
// The mix covers every kind of work HellYeah does, not only documents.
const quickTools: { name: string; href: string; icon: IconType; accent: string; tagline?: string; planned?: true }[] = [
  { name: "Merge PDFs", href: "/tools/merge-pdfs", icon: PiFiles, accent: "[--tool-accent:#c58b3b]", tagline: "Any order, previewed before you download" },
  { name: "Compress PDF", href: "/tools/compress-pdf", icon: PiArrowsInSimple, accent: "[--tool-accent:#c58b3b]" },
  { name: "Remove Background", href: "/tools/remove-background", icon: PiSelectionBackground, accent: "[--tool-accent:#c0619a]" },
  { name: "Video Editor", href: "/tools/video-editor", icon: PiMonitorPlay, accent: "[--tool-accent:#7b68d6]" },
  { name: "Edit PDF & Add Signature", href: "/tools/edit-pdf", icon: PiPencilSimpleLine, accent: "[--tool-accent:#dd626c]" },
  { name: "Screen Recorder", href: "/tools/screen-recorder", icon: PiVideoCamera, accent: "[--tool-accent:#c4703f]" },
  { name: "Screenshot Editor", href: "/tools/design-editor", icon: PiPaintBrush, accent: "[--tool-accent:#b45ec4]" },
  { name: "PDF to Word", href: "/tools/pdf-to-word", icon: PiFileText, accent: "[--tool-accent:#6476ca]" },
]

const categories = ["All", ...homeSections]

const sectionAccent: Record<string, string> = {
  Image: "[--tool-accent:#c0619a]",
  Video: "[--tool-accent:#7b68d6]",
  Audio: "[--tool-accent:#2e9b8c]",
  Product: "[--tool-accent:#c4703f]",
  Design: "[--tool-accent:#b45ec4]",
  Workflow: "[--tool-accent:#3996a2]",
  "Scan & Workflow": "[--tool-accent:#3996a2]",
  "Page Management": "[--tool-accent:#c58b3b]",
  "Edit & Annotate": "[--tool-accent:#dd626c]",
  "Create & Convert → PDF": "[--tool-accent:#4a86c5]",
  "Convert → Other": "[--tool-accent:#6476ca]",
  "Security & Privacy": "[--tool-accent:#349779]",
  Business: "[--tool-accent:#ba7447]",
  "Collaborate & Share": "[--tool-accent:#458fa6]",
}

export function DashboardContent() {
  const [query, setQuery] = React.useState("")
  const [activeCategory, setActiveCategory] = React.useState<string>("All")
  const searchRef = React.useRef<HTMLInputElement>(null)

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTools = homeTools.filter((tool) => {
    const isInCategory = activeCategory === "All" || tool.section === activeCategory
    const matchesQuery = !normalizedQuery || `${tool.name} ${tool.description} ${tool.section} ${tool.keywords.join(" ")}`.toLowerCase().includes(normalizedQuery)
    return isInCategory && matchesQuery
  })

  const groupedTools = homeSections.map((category) => ({
    category,
    tools: visibleTools.filter((tool) => tool.section === category),
  })).filter((group) => group.tools.length > 0)

  return (
    <div className="relative isolate min-h-full text-foreground">
      <div className="dashboard-hero-background pointer-events-none absolute z-0 hidden lg:block" aria-hidden="true">
        <StudioScenicBackground />
      </div>
      <div className="relative z-10 mx-auto w-full max-w-[1176px] px-5 py-12 sm:px-7 md:py-16 lg:px-7">
        <section aria-labelledby="dashboard-heading">
          <h1 id="dashboard-heading" className="max-w-[820px] text-[clamp(40px,5vw,72px)] leading-[0.95] font-semibold tracking-[-0.062em]">
            Make anything.
            <br />
            <span className="dashboard-title-accent">Right in your browser.</span>
          </h1>
          <p className="mt-7 max-w-[600px] text-[16px] leading-7 text-muted-foreground">
            HellYeah is a creative studio that runs on your device: edit documents, photos, video and audio, design graphics, record product demos, then chain it all into workflows. Nothing is uploaded. No accounts, no watermarks, no surprises.
          </p>

          <label className="brand-mode-search mt-9 flex h-[62px] max-w-[860px] items-center gap-4 rounded-2xl border border-border bg-card/80 px-5 text-muted-foreground shadow-[0_12px_50px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] focus-within:border-muted-foreground/70 focus-within:text-foreground">
            <PiMagnifyingGlass className="size-[19px] shrink-0" aria-hidden="true" />
            <span className="sr-only">Search tools</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="What do you want to do?"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden rounded-md border border-border bg-background/40 px-2 py-1 text-[10px] leading-none text-muted-foreground sm:block">CTRL K</kbd>
          </label>

        </section>

        <section className="mt-14" aria-labelledby="start-with-heading">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Start here</p>
              <h2 id="start-with-heading" className="mt-1 text-[22px] font-semibold tracking-[-0.035em]">Most-used tools</h2>
            </div>
            <span className="hidden text-[12px] text-muted-foreground sm:block">Files stay on your device</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {quickTools.map((tool, index) => {
              const isFeature = index === 0
              return (
                <SoftPillButton
                  key={tool.name}
                  as={Link}
                  href={tool.href}
                  variant={isFeature ? "feature" : "secondary"}
                  roundedClassName="rounded-2xl"
                  contentClassName="flex h-full flex-col justify-between"
                  className={cn(
                    "text-left p-5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:-translate-y-0.5",
                    tool.accent,
                    isFeature
                      ? "min-h-[292px] sm:col-span-2 lg:row-span-2 p-6 sm:p-7 relative overflow-hidden"
                      : "min-h-[140px] relative overflow-hidden"
                  )}
                >
                  {isFeature ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-6 -top-6 sm:-right-4 sm:-top-4 w-[250px] sm:w-[320px] h-[220px] sm:h-[280px] select-none z-0 opacity-25 saturate-75 transition-all duration-300 ease-out group-hover:opacity-40 group-hover:scale-[1.03] group-hover:translate-x-1 group-hover:-translate-y-1 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                    >
                      <ToolCardGraphic toolName={tool.name} icon={tool.icon} isFeature className="h-full w-full text-white" />
                    </div>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-3 -top-3 sm:-right-2 sm:-top-2 w-[145px] sm:w-[165px] h-[120px] sm:h-[135px] select-none z-0 opacity-40 saturate-75 dark:opacity-18 transition-all duration-300 ease-out group-hover:opacity-62 dark:group-hover:opacity-35 group-hover:scale-[1.04] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                    >
                      <ToolCardGraphic toolName={tool.name} icon={tool.icon} className="h-full w-full text-neutral-950 dark:text-white" />
                    </div>
                  )}
                  <div className="flex items-start justify-between w-full relative z-10">
                    <span
                      className={cn(
                        "flex items-center justify-center rounded-xl border transition-colors",
                        isFeature
                          ? "size-11 border-white/10 bg-white/10 text-white"
                          : "size-10 border-black/10 bg-black/[0.04] text-neutral-900 group-hover:bg-black/[0.08] group-hover:border-black/20 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300 dark:group-hover:bg-white/[0.08] dark:group-hover:border-white/[0.14]"
                      )}
                    >
                      <tool.icon className={isFeature ? "size-5" : "size-[18px]"} aria-hidden="true" />
                    </span>
                    {tool.planned || isPlannedPath(tool.href) ? <SoonTag inverted={isFeature} /> : (
                    <PiArrowUpRight
                      className={cn(
                        "size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                        isFeature
                          ? "text-neutral-400 group-hover:text-white"
                          : "text-neutral-500 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200"
                      )}
                      aria-hidden="true"
                    />
                    )}
                  </div>
                  <div className="mt-auto pt-6 relative z-10">
                    {isFeature && tool.tagline && (
                      <span className="mb-2 block text-[12px] font-normal text-neutral-200">
                        {tool.tagline}
                      </span>
                    )}
                    <span
                      className={cn(
                        isFeature
                          ? "text-[24px] sm:text-[26px] font-semibold tracking-[-0.03em] text-white"
                          : "text-[15px] font-medium tracking-tight text-neutral-800 group-hover:text-neutral-950 dark:text-neutral-200 dark:group-hover:text-white",
                        "block"
                      )}
                    >
                      {tool.name}
                    </span>
                  </div>
                </SoftPillButton>
              )
            })}
          </div>
        </section>

        <section className="mt-24 border-t border-border/70 pt-16" aria-labelledby="professional-tools-heading">
          {/* Section Header */}
          <div className="max-w-[680px]">
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              <span className="inline-block size-1.5 rounded-full bg-primary" aria-hidden="true" />
              <span>Full Toolkit</span>
              <span aria-hidden="true">·</span>
              <span>{homeTools.length} Tools</span>
            </div>
            <h2 id="professional-tools-heading" className="mt-2.5 text-[28px] sm:text-[32px] font-semibold tracking-[-0.04em] text-foreground">
              Every tool
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
              PDF, image, video and audio tools in one place. No watermark, no sign-up, and nothing is uploaded.
            </p>
          </div>

          {/* Horizontal Category Pill Bar */}
          <div className="relative mt-8">
            <div
              className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_calc(100%-56px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,black_calc(100%-56px),transparent_100%)] sm:flex-wrap sm:overflow-visible sm:[mask-image:none] sm:[-webkit-mask-image:none]"
              role="tablist"
              aria-label="Tool categories"
            >
              {categories.map((category) => {
                const isSelected = activeCategory === category

                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveCategory(category)}
                    className={`shrink-0 rounded-full border px-4 py-1.5 text-[13px] transition-all duration-150 whitespace-nowrap active:scale-[0.98] ${
                      isSelected
                        ? "border-foreground/35 bg-foreground/10 font-medium text-foreground shadow-[0_1px_8px_rgba(0,0,0,0.06)] dark:border-white/35 dark:bg-white/10 dark:text-white dark:shadow-[0_1px_8px_rgba(255,255,255,0.05)]"
                        : "border-border/70 bg-card/30 text-muted-foreground hover:border-foreground/25 hover:bg-card/70 hover:text-foreground dark:border-white/10 dark:bg-card/20 dark:hover:border-white/20 dark:hover:bg-white/[0.06]"
                    }`}
                  >
                    {category}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Tools Area */}
          <div className="mt-12">
            {groupedTools.length ? (
              <div className="space-y-12">
                {groupedTools.map((group) => (
                  <section
                    key={group.category}
                    aria-labelledby={`category-${group.category.replace(/\W+/g, "-").toLowerCase()}`}
                    className={sectionAccent[group.category] ?? "[--tool-accent:#6476ca]"}
                  >
                    {/* Category hairline divider */}
                    <div className="mb-6 flex items-center gap-3">
                      <h3 id={`category-${group.category.replace(/\W+/g, "-").toLowerCase()}`} className="text-[12px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{group.category}</h3>
                      <div className="h-px flex-1 bg-border/40" />
                      <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                        {group.tools.length} {group.tools.length === 1 ? "tool" : "tools"}
                      </span>
                    </div>

                    <div className={toolGridClassName}>
                      {group.tools.map((tool) => (
                        <ToolCard key={tool.id} name={tool.name} description={tool.description} icon={tool.icon} href={tool.href} />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border py-16 text-center">
                <p className="text-sm font-medium">No tools found</p>
                <p className="mt-1 text-xs text-muted-foreground">Try a different search or category.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

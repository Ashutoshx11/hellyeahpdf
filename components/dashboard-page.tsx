"use client"

import * as React from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { ToolCardGraphic } from "@/components/tool-card-graphics"
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Camera,
  FileSignature,
  FileText,
  Files,
  ImageIcon,
  Minimize2,
  PenLine,
  ScanLine,
  Scissors,
  Search,
  Sparkles,
} from "lucide-react"

const quickTools = [
  { name: "Edit PDF & Add Signature", href: "/tools/edit-annotate", icon: PenLine },
  { name: "Sign PDF", href: "/tools/security-privacy", icon: FileSignature },
  { name: "Merge PDFs", href: "/tools/page-management", icon: Files },
  { name: "Compress PDF", href: "/tools/page-management", icon: Minimize2 },
  { name: "Split PDF", href: "/tools/page-management", icon: Scissors },
  { name: "PDF to Word", href: "/tools/convert-other", icon: FileText },
  { name: "Images to PDF", href: "/tools/create-convert-pdf", icon: ImageIcon },
  { name: "Scan Document", href: "/tools/scan-workflow", icon: Camera },
]

const categories = [
  "All",
  "Scan & Workflow",
  "Page Management",
  "Edit & Annotate",
  "Convert → PDF",
  "Convert → Other",
  "Security & Privacy",
  "AI Tools",
  "Business",
  "Collaborate & Share",
] as const

type Category = (typeof categories)[number]

const professionalTools: { name: string; description: string; category: Exclude<Category, "All">; href: string; icon: typeof ScanLine }[] = [
  { name: "Scan Document", description: "Turn a paper document into a clear, searchable PDF.", category: "Scan & Workflow", href: "/tools/scan-workflow", icon: ScanLine },
  { name: "PDF Workflow Builder", description: "Combine repeatable PDF actions into one workflow.", category: "Scan & Workflow", href: "/tools/scan-workflow", icon: Sparkles },
  { name: "Merge PDFs", description: "Combine multiple files in exactly the order you need.", category: "Page Management", href: "/tools/page-management", icon: Files },
  { name: "Split PDF", description: "Extract pages or divide a PDF into separate files.", category: "Page Management", href: "/tools/page-management", icon: Scissors },
  { name: "Edit PDF", description: "Add and update text, shapes, links, and images.", category: "Edit & Annotate", href: "/tools/edit-annotate", icon: PenLine },
  { name: "Add Signature", description: "Sign documents directly in your browser.", category: "Edit & Annotate", href: "/tools/edit-annotate", icon: FileSignature },
  { name: "Images to PDF", description: "Create a polished PDF from JPG, PNG, and more.", category: "Convert → PDF", href: "/tools/create-convert-pdf", icon: ImageIcon },
  { name: "Document to PDF", description: "Convert office documents into portable PDFs.", category: "Convert → PDF", href: "/tools/create-convert-pdf", icon: FileText },
  { name: "PDF to Word", description: "Make PDF content editable in a Word document.", category: "Convert → Other", href: "/tools/convert-other", icon: FileText },
  { name: "Export PDF Images", description: "Save embedded images without losing quality.", category: "Convert → Other", href: "/tools/convert-other", icon: ImageIcon },
  { name: "Protect PDF", description: "Encrypt sensitive documents with a password.", category: "Security & Privacy", href: "/tools/security-privacy", icon: FileSignature },
  { name: "Redact PDF", description: "Permanently remove confidential information.", category: "Security & Privacy", href: "/tools/security-privacy", icon: PenLine },
  { name: "Summarize PDF", description: "Get the important ideas from long documents quickly.", category: "AI Tools", href: "/tools/ai-tools", icon: Sparkles },
  { name: "Ask your PDF", description: "Find answers inside a document using natural language.", category: "AI Tools", href: "/tools/ai-tools", icon: Search },
  { name: "Create Invoice", description: "Build clean, downloadable client invoices.", category: "Business", href: "/tools/business", icon: BriefcaseBusiness },
  { name: "Share for Review", description: "Send a document for comments and approval.", category: "Collaborate & Share", href: "/tools/collaborate-share", icon: ArrowUpRight },
]

export function DashboardContent() {
  const [query, setQuery] = React.useState("")
  const [activeCategory, setActiveCategory] = React.useState<Category>("All")
  const searchRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }

    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTools = professionalTools.filter((tool) => {
    const isInCategory = activeCategory === "All" || tool.category === activeCategory
    const matchesQuery = !normalizedQuery || `${tool.name} ${tool.description} ${tool.category}`.toLowerCase().includes(normalizedQuery)
    return isInCategory && matchesQuery
  })

  const groupedTools = categories.slice(1).map((category) => ({
    category,
    tools: visibleTools.filter((tool) => tool.category === category),
  })).filter((group) => group.tools.length > 0)

  return (
    <div className="relative isolate min-h-full text-foreground">
      <div className="dashboard-nature-background pointer-events-none absolute top-0 right-0 z-0 hidden h-[760px] w-[68%] md:block" aria-hidden="true" />
      <div className="relative z-10 mx-auto w-full max-w-[1176px] px-5 py-12 sm:px-7 md:py-[72px] lg:px-7">
        <section aria-labelledby="dashboard-heading">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
            <span className="brand-mode-pill rounded-full border border-border bg-card/60 px-3 py-1.5">67 tools</span>
            <span>Private by default</span>
            <span aria-hidden="true">·</span>
            <span>Works offline</span>
          </div>

          <h1 id="dashboard-heading" className="mt-7 max-w-[820px] text-[48px] leading-[0.95] font-semibold tracking-[-0.062em] sm:text-[64px] lg:text-[72px]">
            Your PDFs,
            <br />
            <span className="dashboard-title-accent">finally simple.</span>
          </h1>
          <p className="mt-7 max-w-[600px] text-[16px] leading-7 text-muted-foreground">
            Edit, sign, merge, compress, and convert without uploading a thing. No accounts, no watermarks, no surprises.
          </p>

          <label className="brand-mode-search mt-9 flex h-[62px] max-w-[860px] items-center gap-4 rounded-2xl border border-border bg-card/80 px-5 text-muted-foreground shadow-[0_12px_50px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] focus-within:border-muted-foreground/70 focus-within:text-foreground">
            <Search className="size-[19px] shrink-0" aria-hidden="true" />
            <span className="sr-only">Search PDF tools</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="What do you want to do with your PDF?"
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
                  variant={isFeature ? "primary" : "secondary"}
                  roundedClassName="rounded-2xl"
                  contentClassName="flex h-full flex-col justify-between"
                  className={cn(
                    "text-left p-5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:-translate-y-0.5",
                    isFeature
                      ? "min-h-[292px] sm:col-span-2 lg:row-span-2 p-6 sm:p-7 relative overflow-hidden"
                      : "min-h-[140px] relative overflow-hidden"
                  )}
                >
                  {isFeature ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-6 -top-6 sm:-right-4 sm:-top-4 w-[250px] sm:w-[320px] h-[220px] sm:h-[280px] select-none z-0 opacity-25 dark:opacity-60 transition-all duration-300 ease-out group-hover:opacity-40 dark:group-hover:opacity-85 group-hover:scale-[1.03] group-hover:translate-x-1 group-hover:-translate-y-1 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                    >
                      <ToolCardGraphic toolName={tool.name} isFeature className="h-full w-full text-white dark:text-neutral-950" />
                    </div>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-3 -top-3 sm:-right-2 sm:-top-2 w-[145px] sm:w-[165px] h-[120px] sm:h-[135px] select-none z-0 opacity-55 dark:opacity-15 transition-all duration-300 ease-out group-hover:opacity-80 dark:group-hover:opacity-30 group-hover:scale-[1.04] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                    >
                      <ToolCardGraphic toolName={tool.name} className="h-full w-full text-neutral-950 dark:text-white" />
                    </div>
                  )}
                  <div className="flex items-start justify-between w-full relative z-10">
                    <span
                      className={cn(
                        "flex items-center justify-center rounded-xl border transition-colors",
                        isFeature
                          ? "size-11 border-white/10 bg-white/10 text-white dark:border-black/15 dark:bg-black/10 dark:text-neutral-900"
                          : "size-10 border-black/10 bg-black/[0.04] text-neutral-900 group-hover:bg-black/[0.08] group-hover:border-black/20 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300 dark:group-hover:bg-white/[0.08] dark:group-hover:border-white/[0.14]"
                      )}
                    >
                      <tool.icon className={isFeature ? "size-5" : "size-[18px]"} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <ArrowUpRight
                      className={cn(
                        "size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                        isFeature
                          ? "text-neutral-400 group-hover:text-white dark:text-neutral-600 dark:group-hover:text-neutral-950"
                          : "text-neutral-500 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200"
                      )}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-auto pt-6 relative z-10">
                    {isFeature && (
                      <span className="mb-2 block text-[12px] font-normal text-neutral-400 dark:text-neutral-500">
                        The complete editor
                      </span>
                    )}
                    <span
                      className={cn(
                        isFeature
                          ? "text-[24px] sm:text-[26px] font-semibold tracking-[-0.03em] text-white dark:text-neutral-950"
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

        <section className="mt-24 border-t border-border pt-16" aria-labelledby="professional-tools-heading">
          <div className="grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-16">
            <div>
              <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Explore</p>
              <h2 id="professional-tools-heading" className="mt-2 text-[28px] leading-[1.05] font-semibold tracking-[-0.045em]">Every tool.<br />One quiet place.</h2>
              <p className="mt-4 text-[13px] leading-5 text-muted-foreground">Browse the full toolkit by what you need to accomplish.</p>

              <div className="no-scrollbar mt-7 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:items-start" role="tablist" aria-label="PDF tool categories">
                {categories.map((category) => (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={activeCategory === category}
                    onClick={() => setActiveCategory(category)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-left text-[12px] transition-colors ${activeCategory === category
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                      }`}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>

            <div>
              {groupedTools.length ? groupedTools.map((group) => (
                <section key={group.category} className="mb-10" aria-labelledby={`category-${group.category.replace(/\W+/g, "-").toLowerCase()}`}>
                  <h3 id={`category-${group.category.replace(/\W+/g, "-").toLowerCase()}`} className="border-b border-border pb-3 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                    {group.category}
                  </h3>
                  <div>
                    {group.tools.map((tool) => (
                      <Link key={tool.name} href={tool.href} className="group flex min-h-[72px] items-center gap-4 border-b border-border/70 py-3 transition-colors hover:text-foreground">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card/70 transition-colors group-hover:border-muted-foreground/60">
                          <tool.icon className="size-4" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-medium">{tool.name}</span>
                          <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{tool.description}</span>
                        </span>
                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </section>
              )) : (
                <div className="rounded-2xl border border-dashed border-border py-14 text-center">
                  <p className="text-sm font-medium">No tools found</p>
                  <p className="mt-1 text-xs text-muted-foreground">Try a different search or category.</p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

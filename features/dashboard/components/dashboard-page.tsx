"use client"

import * as React from "react"
import Link from "next/link"
import { isPlannedPath } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { PdfScenicBackground } from "./graphics/pdf-scenic-background"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { ToolCardGraphic } from "./graphics/tool-card-graphics"
import type { IconType } from "react-icons"
import {
  PiArrowClockwise,
  PiArrowArcRight,
  PiArrowsInLineVertical,
  PiArrowsOutSimple,
  PiCards,
  PiListNumbers,
  PiPaintBucket,
  PiStackPlus,
  PiArrowsDownUp,
  PiArrowsInSimple,
  PiBookOpenText,
  PiCircleHalf,
  PiGitDiff,
  PiFileDashed,
  PiSwap,
  PiFilePlus,
  PiSquareSplitHorizontal,
  PiSquaresFour,
  PiArrowUpRight,
  PiBriefcase,
  PiCamera,
  PiChatCircleText,
  PiDrop,
  PiEraser,
  PiExport,
  PiEyeSlash,
  PiFileMinus,
  PiFiles,
  PiFileText,
  PiFileTxt,
  PiHash,
  PiInfo,
  PiTextAa,
  PiTextT,
  PiRows,
  PiStackSimple,
  PiStamp,
  PiWrench,
  PiImage,
  PiListChecks,
  PiLock,
  PiLockOpen,
  PiMagnifyingGlass,
  PiPencilSimpleLine,
  PiPresentation,
  PiReceipt,
  PiScan,
  PiScissors,
  PiShareNetwork,
  PiSignature,
  PiSparkle,
} from "react-icons/pi"

function SoonTag({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-medium", inverted
      ? "border-white/20 text-neutral-300 dark:border-black/20 dark:text-neutral-700"
      : "border-black/10 text-neutral-500 dark:border-white/10 dark:text-neutral-400")}>
      Soon
    </span>
  )
}

// The featured (first) card is always a tool that works today; unbuilt ones show a "Soon" tag.
const quickTools: { name: string; href: string; icon: IconType; accent: string; tagline?: string; planned?: true }[] = [
  { name: "Merge PDFs", href: "/tools/merge-pdfs", icon: PiFiles, accent: "[--tool-accent:#c58b3b]", tagline: "Any order, previewed before you download" },
  { name: "Compress PDF", href: "/tools/compress-pdf", icon: PiArrowsInSimple, accent: "[--tool-accent:#c58b3b]" },
  { name: "Split PDF", href: "/tools/split-pdf", icon: PiScissors, accent: "[--tool-accent:#c58b3b]" },
  { name: "Images to PDF", href: "/tools/images-to-pdf", icon: PiImage, accent: "[--tool-accent:#4a86c5]" },
  { name: "Unlock PDF", href: "/tools/unlock-pdf", icon: PiLockOpen, accent: "[--tool-accent:#349779]" },
  { name: "Scan Document", href: "/tools/scan-document", icon: PiCamera, accent: "[--tool-accent:#3996a2]" },
  { name: "Edit PDF & Add Signature", href: "/tools/edit-pdf", icon: PiPencilSimpleLine, accent: "[--tool-accent:#dd626c]" },
  { name: "PDF to Word", href: "/tools/pdf-to-word", icon: PiFileText, accent: "[--tool-accent:#6476ca]" },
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

const categoryAccent: Record<Exclude<Category, "All">, string> = {
  "Scan & Workflow": "[--tool-accent:#3996a2]",
  "Page Management": "[--tool-accent:#c58b3b]",
  "Edit & Annotate": "[--tool-accent:#dd626c]",
  "Convert → PDF": "[--tool-accent:#4a86c5]",
  "Convert → Other": "[--tool-accent:#6476ca]",
  "Security & Privacy": "[--tool-accent:#349779]",
  "AI Tools": "[--tool-accent:#826bc4]",
  Business: "[--tool-accent:#ba7447]",
  "Collaborate & Share": "[--tool-accent:#458fa6]",
}

const toolCategories = categories.slice(1) as readonly Exclude<Category, "All">[]

const professionalTools: { name: string; description: string; category: Exclude<Category, "All">; href: string; icon: IconType; planned?: true }[] = [
  // Scan & Workflow
  { name: "Scan Document", description: "Turn a paper document into a clear, searchable PDF.", category: "Scan & Workflow", href: "/tools/scan-document", icon: PiScan },
  { name: "OCR PDF", description: "Make scanned PDFs searchable and copy their text.", category: "Scan & Workflow", href: "/tools/ocr-pdf", icon: PiTextT },
  { name: "PDF Workflow Builder", description: "Combine repeatable PDF actions into one workflow.", category: "Scan & Workflow", href: "/tools/workflow-builder", icon: PiSparkle },

  // Page Management
  { name: "Merge PDFs", description: "Combine multiple files in exactly the order you need.", category: "Page Management", href: "/tools/merge-pdfs", icon: PiFiles },
  { name: "Split PDF", description: "Extract pages or divide a PDF into separate files.", category: "Page Management", href: "/tools/split-pdf", icon: PiScissors },
  { name: "Organize Pages", description: "Reorder, duplicate, or delete specific pages easily.", category: "Page Management", href: "/tools/organize-pages", icon: PiFiles },
  { name: "Rotate PDF", description: "Fix upside-down pages with permanent 90° rotations.", category: "Page Management", href: "/tools/rotate-pdf", icon: PiArrowClockwise },
  { name: "Delete Pages", description: "Remove the pages you list and keep the rest.", category: "Page Management", href: "/tools/delete-pages", icon: PiFileMinus },
  { name: "Extract Pages", description: "Save just the pages you choose as a new PDF.", category: "Page Management", href: "/tools/extract-pages", icon: PiExport },
  { name: "Reverse Pages", description: "Put the pages in the opposite order.", category: "Page Management", href: "/tools/reverse-pages", icon: PiArrowsDownUp },
  { name: "Pages Per Sheet", description: "Print 2, 4, 6, 9 or 16 pages on each sheet.", category: "Page Management", href: "/tools/pages-per-sheet", icon: PiSquaresFour },
  { name: "Make a Booklet", description: "Print double-sided, fold and staple into a booklet.", category: "Page Management", href: "/tools/booklet", icon: PiBookOpenText },
  { name: "Add Blank Pages", description: "Insert blank pages wherever you need them.", category: "Page Management", href: "/tools/add-blank-pages", icon: PiFilePlus },
  { name: "Remove Blank Pages", description: "Find empty pages and remove them in one go.", category: "Page Management", href: "/tools/remove-blank-pages", icon: PiFileDashed },
  { name: "Split Pages in Half", description: "Cut scanned two-page spreads into single pages.", category: "Page Management", href: "/tools/split-pages-in-half", icon: PiSquareSplitHorizontal },
  { name: "Collate Two-Sided Scan", description: "Fronts then backs become front, back, front, back.", category: "Page Management", href: "/tools/duplex-collate", icon: PiCards },
  { name: "Combine into One Page", description: "Join every page into one long page.", category: "Page Management", href: "/tools/combine-one-page", icon: PiArrowsInLineVertical },
  { name: "Fix Page Size", description: "Put every page on A4, Letter or another size.", category: "Page Management", href: "/tools/fix-page-size", icon: PiArrowsOutSimple },
  { name: "Rotate by Any Angle", description: "Straighten crooked scans or tilt pages.", category: "Page Management", href: "/tools/rotate-custom", icon: PiArrowArcRight },
  { name: "Overlay PDFs", description: "Put a letterhead or stamp over or under each page.", category: "Page Management", href: "/tools/overlay-pdf", icon: PiStackPlus },
  { name: "Posterize PDF", description: "Print one page across several sheets as a poster.", category: "Page Management", href: "/tools/posterize-pdf", icon: PiSquaresFour },
  { name: "Repair PDF", description: "Recover a damaged PDF that won’t open properly.", category: "Page Management", href: "/tools/repair-pdf", icon: PiWrench },

  // Edit & Annotate
  { name: "Edit PDF", description: "Annotate, highlight, add text boxes, shapes and images.", category: "Edit & Annotate", href: "/tools/edit-pdf", icon: PiPencilSimpleLine },
  { name: "Sign PDF", description: "Type, draw or upload a signature and place it on the pages.", category: "Edit & Annotate", href: "/tools/sign-pdf", icon: PiSignature },
  { name: "Fill PDF Forms", description: "Complete form fields, checkboxes, and export cleanly.", category: "Edit & Annotate", href: "/tools/edit-pdf", icon: PiListChecks },
  { name: "Add Watermark", description: "Write DRAFT or CONFIDENTIAL across your pages.", category: "Edit & Annotate", href: "/tools/add-watermark", icon: PiDrop },
  { name: "Page Numbers", description: "Number pages in the corner and style you choose.", category: "Edit & Annotate", href: "/tools/page-numbers", icon: PiHash },
  { name: "Header & Footer", description: "Add running text, dates and page numbers.", category: "Edit & Annotate", href: "/tools/header-footer", icon: PiRows },
  { name: "Bates Numbering", description: "Unique, zero-padded page numbers for legal review.", category: "Edit & Annotate", href: "/tools/bates-numbering", icon: PiStamp },
  { name: "Compare PDFs", description: "See every word, picture and layout change between two versions.", category: "Edit & Annotate", href: "/tools/compare-pdfs", icon: PiGitDiff },
  { name: "Grayscale PDF", description: "Black and white for printing, text kept.", category: "Edit & Annotate", href: "/tools/grayscale-pdf", icon: PiCircleHalf },
  { name: "Invert Colours", description: "White text on black, for reading at night.", category: "Edit & Annotate", href: "/tools/invert-colors", icon: PiSwap },
  { name: "Flatten PDF", description: "Make filled forms and comments permanent.", category: "Edit & Annotate", href: "/tools/flatten-pdf", icon: PiStackSimple },
  { name: "Remove Annotations", description: "Strip comments, highlights and drawings.", category: "Edit & Annotate", href: "/tools/remove-annotations", icon: PiEraser },
  { name: "Background Colour", description: "Colour the paper behind your text and pictures.", category: "Edit & Annotate", href: "/tools/background-color", icon: PiPaintBucket },
  { name: "Page Labels", description: "Number pages i, ii, iii, then 1, 2, 3 in viewers.", category: "Edit & Annotate", href: "/tools/page-labels", icon: PiListNumbers },

  // Convert → PDF
  { name: "Images to PDF", description: "Create a polished PDF from JPG, PNG, and more.", category: "Convert → PDF", href: "/tools/images-to-pdf", icon: PiImage },
  { name: "Document to PDF", description: "Convert office documents into portable PDFs.", category: "Convert → PDF", href: "/tools/office-to-pdf", icon: PiFileText },
  { name: "Text to PDF", description: "Turn plain text or a .txt file into a clean PDF.", category: "Convert → PDF", href: "/tools/text-to-pdf", icon: PiTextAa },

  // Convert → Other
  { name: "PDF to Images", description: "Save pages as PNG or JPG at 72, 150 or 300 DPI.", category: "Convert → Other", href: "/tools/pdf-to-images", icon: PiImage },
  { name: "PDF to Word", description: "Make PDF content editable in a Word document.", category: "Convert → Other", href: "/tools/pdf-to-word", icon: PiFileText },
  { name: "Export PDF Images", description: "Save embedded images without losing quality.", category: "Convert → Other", href: "/tools/extract-images", icon: PiImage },
  { name: "PDF to Text", description: "Save the text as a plain .txt file.", category: "Convert → Other", href: "/tools/pdf-to-text", icon: PiFileTxt },

  // Security & Privacy
  { name: "Unlock PDF", description: "Remove a password or printing and editing restrictions.", category: "Security & Privacy", href: "/tools/unlock-pdf", icon: PiLockOpen },
  { name: "Protect PDF", description: "Encrypt sensitive documents with a password.", category: "Security & Privacy", href: "/tools/protect-pdf", icon: PiLock },
  { name: "Edit Metadata", description: "Change or remove the title, author and hidden details.", category: "Security & Privacy", href: "/tools/edit-metadata", icon: PiInfo },
  { name: "Redact PDF", description: "Permanently remove confidential information.", category: "Security & Privacy", href: "/tools/edit-pdf", icon: PiEyeSlash },

  // AI Tools
  { name: "Summarize PDF", description: "Get the important ideas from long documents quickly.", category: "AI Tools", href: "/tools/ai-tools", icon: PiSparkle },
  { name: "Ask your PDF", description: "Find answers inside a document using natural language.", category: "AI Tools", href: "/tools/ai-tools", icon: PiChatCircleText },

  // Business
  { name: "Create Invoice", description: "Build clean, downloadable client invoices.", category: "Business", href: "/tools/gst-invoice", icon: PiReceipt },
  { name: "Business Contracts", description: "Draft standard agreements ready for e-signatures.", category: "Business", href: "/tools/business", icon: PiBriefcase, planned: true },

  // Collaborate & Share
  { name: "P2P File Share", description: "Send any file straight to another device, encrypted. Nothing is uploaded.", category: "Collaborate & Share", href: "/tools/p2p-share", icon: PiShareNetwork },
  { name: "Collab Whiteboard", description: "Real-time P2P drawing — no server, no upload.", category: "Collaborate & Share", href: "/tools/collaborate-share", icon: PiPresentation, planned: true },
  { name: "Share for Review", description: "Send a document for comments and approval.", category: "Collaborate & Share", href: "/tools/collaborate-share", icon: PiArrowUpRight, planned: true },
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

  const groupedTools = toolCategories.map((category) => ({
    category,
    tools: visibleTools.filter((tool) => tool.category === category),
  })).filter((group) => group.tools.length > 0)

  return (
    <div className="relative isolate min-h-full text-foreground">
      <div className="dashboard-hero-background pointer-events-none absolute z-0 hidden lg:block" aria-hidden="true">
        <PdfScenicBackground />
      </div>
      <div className="relative z-10 mx-auto w-full max-w-[1176px] px-5 py-12 sm:px-7 md:py-[72px] lg:px-7">
        <section aria-labelledby="dashboard-heading">
          <h1 id="dashboard-heading" className="max-w-[820px] text-[48px] leading-[0.95] font-semibold tracking-[-0.062em] sm:text-[64px] lg:text-[72px]">
            Your PDFs,
            <br />
            <span className="dashboard-title-accent">finally simple.</span>
          </h1>
          <p className="mt-7 max-w-[600px] text-[16px] leading-7 text-muted-foreground">
            Edit, sign, merge, split, compress and convert PDFs, plus GST invoices and filing prep, without uploading a thing. No accounts, no watermarks, no surprises.
          </p>

          <label className="brand-mode-search mt-9 flex h-[62px] max-w-[860px] items-center gap-4 rounded-2xl border border-border bg-card/80 px-5 text-muted-foreground shadow-[0_12px_50px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] focus-within:border-muted-foreground/70 focus-within:text-foreground">
            <PiMagnifyingGlass className="size-[19px] shrink-0" aria-hidden="true" />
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
                    tool.accent,
                    isFeature
                      ? "min-h-[292px] sm:col-span-2 lg:row-span-2 p-6 sm:p-7 relative overflow-hidden"
                      : "min-h-[140px] relative overflow-hidden"
                  )}
                >
                  {isFeature ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-6 -top-6 sm:-right-4 sm:-top-4 w-[250px] sm:w-[320px] h-[220px] sm:h-[280px] select-none z-0 opacity-25 saturate-75 dark:opacity-40 transition-all duration-300 ease-out group-hover:opacity-40 dark:group-hover:opacity-55 group-hover:scale-[1.03] group-hover:translate-x-1 group-hover:-translate-y-1 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                    >
                      <ToolCardGraphic toolName={tool.name} isFeature className="h-full w-full text-white dark:text-neutral-950" />
                    </div>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-3 -top-3 sm:-right-2 sm:-top-2 w-[145px] sm:w-[165px] h-[120px] sm:h-[135px] select-none z-0 opacity-40 saturate-75 dark:opacity-18 transition-all duration-300 ease-out group-hover:opacity-62 dark:group-hover:opacity-35 group-hover:scale-[1.04] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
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
                      <tool.icon className={isFeature ? "size-5" : "size-[18px]"} aria-hidden="true" />
                    </span>
                    {tool.planned || isPlannedPath(tool.href) ? <SoonTag inverted={isFeature} /> : (
                    <PiArrowUpRight
                      className={cn(
                        "size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5",
                        isFeature
                          ? "text-neutral-400 group-hover:text-white dark:text-neutral-600 dark:group-hover:text-neutral-950"
                          : "text-neutral-500 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200"
                      )}
                      aria-hidden="true"
                    />
                    )}
                  </div>
                  <div className="mt-auto pt-6 relative z-10">
                    {isFeature && tool.tagline && (
                      <span className="mb-2 block text-[12px] font-normal text-neutral-400 dark:text-neutral-500">
                        {tool.tagline}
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

        <section className="mt-24 border-t border-border/70 pt-16" aria-labelledby="professional-tools-heading">
          {/* Section Header */}
          <div className="max-w-[680px]">
            <div className="flex items-center gap-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              <span className="inline-block size-1.5 rounded-full bg-primary" aria-hidden="true" />
              <span>Full Toolkit</span>
              <span aria-hidden="true">·</span>
              <span>67 Tools</span>
            </div>
            <h2 id="professional-tools-heading" className="mt-2.5 text-[28px] sm:text-[32px] font-semibold tracking-[-0.04em] text-foreground">
              Professional PDF Tools
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
              All-in-one free PDF toolkit. 67 tools, no watermark, no sign-up, works offline.
            </p>
          </div>

          {/* Horizontal Category Pill Bar */}
          <div className="relative mt-8">
            <div
              className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_calc(100%-56px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,black_calc(100%-56px),transparent_100%)]"
              role="tablist"
              aria-label="PDF tool categories"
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
                    className={categoryAccent[group.category]}
                  >
                    {/* Category hairline divider */}
                    <div className="mb-6 flex items-center gap-3">
                      <h3 id={`category-${group.category.replace(/\W+/g, "-").toLowerCase()}`} className="text-[12px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{group.category}</h3>
                      <div className="h-px flex-1 bg-border/40" />
                      <span className="text-[11px] font-medium tabular-nums text-muted-foreground/60">
                        {group.tools.length} {group.tools.length === 1 ? "tool" : "tools"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                      {group.tools.map((tool) => (
                        <SoftPillButton
                          key={tool.name}
                          as={Link}
                          href={tool.href}
                          variant="secondary"
                          roundedClassName="rounded-2xl"
                          contentClassName="flex h-full flex-col justify-between"
                          className="text-left p-5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:-translate-y-0.5 min-h-[148px] relative overflow-hidden"
                        >
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute -right-3 -top-3 sm:-right-2 sm:-top-2 w-[145px] sm:w-[165px] h-[120px] sm:h-[135px] select-none z-0 opacity-40 saturate-75 dark:opacity-18 transition-all duration-300 ease-out group-hover:opacity-62 dark:group-hover:opacity-35 group-hover:scale-[1.04] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
                          >
                            <ToolCardGraphic
                              toolName={tool.name}
                              icon={tool.icon}
                              className="h-full w-full text-neutral-950 dark:text-white"
                            />
                          </div>

                          <div className="flex items-start justify-between w-full relative z-10">
                            <span
                              className="size-10 flex items-center justify-center rounded-xl border border-black/10 bg-black/[0.04] text-neutral-900 group-hover:bg-black/[0.08] group-hover:border-black/20 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300 dark:group-hover:bg-white/[0.08] dark:group-hover:border-white/[0.14] transition-colors"
                            >
                              <tool.icon className="size-[18px]" aria-hidden="true" />
                            </span>
                            {tool.planned || isPlannedPath(tool.href) ? <SoonTag /> : (
                            <PiArrowUpRight
                              className="size-4 text-neutral-500 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                              aria-hidden="true"
                            />
                            )}
                          </div>

                          <div className="mt-auto pt-5 relative z-10">
                            <span className="block text-[15px] font-medium tracking-tight text-neutral-800 group-hover:text-neutral-950 dark:text-neutral-200 dark:group-hover:text-white">
                              {tool.name}
                            </span>
                            {tool.description && (
                              <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground line-clamp-2">
                                {tool.description}
                              </p>
                            )}
                          </div>
                        </SoftPillButton>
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

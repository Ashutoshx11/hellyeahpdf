import { ArrowUpRight, FileCheck2, Files, WandSparkles } from "lucide-react"

import { DashboardContent } from "@/features/dashboard/components/dashboard-page"
import { GstFilingPrepPage } from "@/features/gst-filing-prep/components/gst-filing-prep-page"
import { GstInvoicePage } from "@/features/gst-invoice/components/gst-invoice-page"
import { MergePdfsPage } from "@/features/merge-pdfs/components/merge-pdfs-page"
import { PageManagementToolPage } from "@/features/page-management/components/page-management-tool-page"
import { PosBillingPage } from "@/features/pos-billing/components/pos-billing-page"
import { RotatePdfPage } from "@/features/rotate-pdf/components/rotate-pdf-page"
import { ScanDocumentPage } from "@/features/scan/components/scan-document-page"
import { WorkflowBuilderPage } from "@/features/workflows/components/workflow-builder-page"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

const highlights = [
  { label: "Documents", value: "24", icon: Files },
  { label: "Completed", value: "18", icon: FileCheck2 },
  { label: "Automations", value: "6", icon: WandSparkles },
]

const pageManagementPaths = new Set([
  "/tools/compress-pdf",
  "/tools/split-pdf",
  "/tools/alternate-mix",
  "/tools/pages-per-sheet",
  "/tools/flip-mirror",
  "/tools/organize-pages",
  "/tools/crop-resize",
  "/tools/pdf-to-zip",
])

export function WorkspacePage({ route }: { route: WorkspaceRoute }) {
  if (route.path === "/dashboard") return <DashboardContent />
  if (route.path === "/tools/scan-document") return <ScanDocumentPage />
  if (route.path === "/tools/workflow-builder") return <WorkflowBuilderPage />
  if (route.path === "/tools/gst-invoice") return <GstInvoicePage />
  if (route.path === "/tools/pos-billing") return <PosBillingPage />
  if (route.path === "/tools/gst-filing-prep") return <GstFilingPrepPage />
  if (route.path === "/tools/merge-pdfs") return <MergePdfsPage route={route} />
  if (route.path === "/tools/rotate-pdf") return <RotatePdfPage route={route} />
  if (pageManagementPaths.has(route.path)) return <PageManagementToolPage route={route} />

  return (
    <div className="flex min-h-full flex-col gap-5 p-4 md:p-6">
      <section className="px-1 py-2 md:py-4">
        <p className="mb-2 text-xs font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-foreground md:text-3xl">{route.title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{route.description}</p>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        {highlights.map((item) => (
          <article key={item.label} className="placeholder-panel rounded-2xl p-5">
            <div className="flex items-start justify-between">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <item.icon className="size-4" aria-hidden="true" />
              </span>
              <ArrowUpRight className="size-4 text-muted-foreground/60" aria-hidden="true" />
            </div>
            <p className="mt-8 text-2xl font-semibold tracking-tight text-foreground">{item.value}</p>
            <p className="mt-1 text-sm text-muted-foreground">{item.label}</p>
          </article>
        ))}
      </div>

      <section className="placeholder-panel min-h-80 flex-1 rounded-2xl p-6">
        <div className="flex items-center justify-between gap-4 border-b border-border/40 pb-4">
          <div>
            <h2 className="text-sm font-medium text-foreground">{route.title} workspace</h2>
            <p className="mt-1 text-xs text-muted-foreground">Your tools and files will appear here.</p>
          </div>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary">Ready</span>
        </div>
      </section>
    </div>
  )
}

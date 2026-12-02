import Link from "next/link"
import { ArrowUpRight, Hourglass } from "lucide-react"

import { ContentPage } from "@/features/content-pages/components/content-page"
import { DashboardContent } from "@/features/dashboard/components/dashboard-page"
import { EditPdfPage } from "@/features/edit-pdf/components/edit-pdf-page"
import { GstFilingPrepPage } from "@/features/gst-filing-prep/components/gst-filing-prep-page"
import { GstInvoicePage } from "@/features/gst-invoice/components/gst-invoice-page"
import { ImagesToPdfPage } from "@/features/images-to-pdf/components/images-to-pdf-page"
import { OfficeToPdfPage } from "@/features/office-to-pdf/components/office-to-pdf-page"
import { PdfToWordPage } from "@/features/pdf-to-word/components/pdf-to-word-page"
import { TextToPdfPage } from "@/features/text-to-pdf/components/text-to-pdf-page"
import { OcrPdfPage } from "@/features/ocr-pdf/components/ocr-pdf-page"
import { P2pSharePage } from "@/features/p2p-share/components/p2p-share-page"
import { EditMetadataPage } from "@/features/edit-metadata/components/edit-metadata-page"
import { PdfToImagesPage } from "@/features/pdf-to-images/components/pdf-to-images-page"
import { ProtectPdfPage } from "@/features/protect-pdf/components/protect-pdf-page"
import { RotatePdfPage } from "@/features/rotate-pdf/components/rotate-pdf-page"
import { UnlockPdfPage } from "@/features/unlock-pdf/components/unlock-pdf-page"
import { RecentFilesPage, StarredPage } from "@/features/library/components/library-pages"
import { MergePdfsPage } from "@/features/merge-pdfs/components/merge-pdfs-page"
import { PageManagementToolPage } from "@/features/page-management/components/page-management-tool-page"
import { SignPdfPage } from "@/features/sign-pdf/components/sign-pdf-page"
import { ComparePdfsPage } from "@/features/compare-pdfs/components/compare-pdfs-page"
import { RemoveBlankPagesPage } from "@/features/remove-blank-pages/components/remove-blank-pages-page"
import { PosBillingPage } from "@/features/pos-billing/components/pos-billing-page"
import { ScanDocumentPage } from "@/features/scan/components/scan-document-page"
import { WorkflowBuilderPage } from "@/features/workflows/components/workflow-builder-page"
import { hubTools, type WorkspaceRoute } from "@/lib/navigation/workspace-routes"

const pageManagementPaths = new Set([
  "/tools/compress-pdf",
  "/tools/split-pdf",
  "/tools/alternate-mix",
  "/tools/pages-per-sheet",
  "/tools/booklet",
  "/tools/add-blank-pages",
  "/tools/split-pages-in-half",
  "/tools/grayscale-pdf",
  "/tools/invert-colors",
  "/tools/flip-mirror",
  "/tools/organize-pages",
  "/tools/crop-resize",
  "/tools/pdf-to-zip",
  "/tools/extract-images",
  "/tools/add-watermark",
  "/tools/page-numbers",
  "/tools/header-footer",
  "/tools/bates-numbering",
  "/tools/delete-pages",
  "/tools/extract-pages",
  "/tools/reverse-pages",
  "/tools/flatten-pdf",
  "/tools/remove-annotations",
  "/tools/repair-pdf",
  "/tools/background-color",
  "/tools/duplex-collate",
  "/tools/combine-one-page",
  "/tools/fix-page-size",
  "/tools/rotate-custom",
  "/tools/overlay-pdf",
  "/tools/posterize-pdf",
  "/tools/page-labels",
])

export function WorkspacePage({ route }: { route: WorkspaceRoute }) {
  if (route.path === "/dashboard") return <DashboardContent />
  if (route.path === "/recent-files") return <RecentFilesPage route={route} />
  if (route.path === "/starred") return <StarredPage route={route} />
  if (["/about", "/technical-blog", "/sponsor", "/donate"].includes(route.path)) return <ContentPage route={route} />
  if (route.path === "/tools/scan-document") return <ScanDocumentPage />
  if (route.path === "/tools/workflow-builder") return <WorkflowBuilderPage />
  if (route.path === "/tools/gst-invoice") return <GstInvoicePage />
  if (route.path === "/tools/pos-billing") return <PosBillingPage />
  if (route.path === "/tools/gst-filing-prep") return <GstFilingPrepPage />
  if (route.path === "/tools/sign-pdf") return <SignPdfPage route={route} />
  if (route.path === "/tools/compare-pdfs") return <ComparePdfsPage route={route} />
  if (route.path === "/tools/remove-blank-pages") return <RemoveBlankPagesPage route={route} />
  if (route.path === "/tools/merge-pdfs") return <MergePdfsPage route={route} />
  if (route.path === "/tools/rotate-pdf") return <RotatePdfPage route={route} />
  if (route.path === "/tools/images-to-pdf") return <ImagesToPdfPage route={route} />
  if (route.path === "/tools/unlock-pdf") return <UnlockPdfPage route={route} />
  if (route.path === "/tools/protect-pdf") return <ProtectPdfPage route={route} />
  if (route.path === "/tools/edit-pdf") return <EditPdfPage route={route} />
  if (route.path === "/tools/pdf-to-images") return <PdfToImagesPage route={route} />
  if (route.path === "/tools/ocr-pdf") return <OcrPdfPage route={route} />
  if (route.path === "/tools/text-to-pdf") return <TextToPdfPage route={route} />
  if (route.path === "/tools/edit-metadata") return <EditMetadataPage route={route} />
  if (route.path === "/tools/pdf-to-word") return <PdfToWordPage key={route.path} route={route} />
  if (route.path === "/tools/pdf-to-text") return <PdfToWordPage key={route.path} route={route} format="txt" />
  if (route.path === "/tools/office-to-pdf") return <OfficeToPdfPage route={route} />
  if (route.path === "/tools/p2p-share") return <P2pSharePage route={route} />
  // Keyed by path so each page tool keeps its own files and settings.
  if (pageManagementPaths.has(route.path)) return <PageManagementToolPage key={route.path} route={route} />

  const tools = hubTools(route)

  return (
    <div className="flex min-h-full flex-col gap-5 p-4 md:p-6">
      <section className="px-1 py-2 md:py-4">
        <p className="mb-2 text-xs font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-foreground md:text-3xl">{route.title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{route.description}</p>
      </section>

      {tools.length ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool.path}>
              <Link href={tool.path} className="placeholder-panel group flex h-full flex-col rounded-2xl p-5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex items-start justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">{tool.title}</span>
                  <ArrowUpRight className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                </span>
                <span className="mt-2 text-xs leading-5 text-muted-foreground">{tool.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <section className="placeholder-panel flex min-h-80 flex-1 flex-col items-center justify-center rounded-2xl p-6 text-center" aria-labelledby="coming-soon-heading">
          <span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Hourglass className="size-4" aria-hidden="true" />
          </span>
          <h2 id="coming-soon-heading" className="mt-4 text-sm font-medium text-foreground">Coming soon</h2>
          <p className="mt-2 max-w-sm text-xs leading-5 text-muted-foreground">This part of Hell Yeah PDF isn’t built yet, so there’s nothing to use here today.</p>
          <Link href="/dashboard" className="mt-5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent">Browse working tools</Link>
        </section>
      )}
    </div>
  )
}

import Link from "next/link"
import { Hourglass } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ToolCard } from "@/components/registry/tool-card"
import { PageContainer, PageHeader, toolGridClassName } from "@/components/workspace/page-layout"

import { ContentPage } from "@/features/content-pages/components/content-page"
import { StudioPage, ToolCountPill } from "@/features/studios/components/studio-page"
import {
  AutoSubtitlesPage,
  CollagePage,
  DeviceMockupsPage,
  ComparePdfsPage,
  CompressAudioPage,
  CompressImagePage,
  CompressVideoPage,
  ConvertImagePage,
  ConvertVideoPage,
  CropImagePage,
  PhotoFiltersPage,
  RotateImagePage,
  WatermarkImagePage,
  DashboardContent,
  DesignEditorPage,
  EditMetadataPage,
  EditPdfPage,
  ExtractAudioPage,
  ExtractFramesPage,
  GifToVideoPage,
  LoopVideoPage,
  MuteVideoPage,
  ReverseVideoPage,
  GstFilingPrepPage,
  GstInvoicePage,
  ImageEditorPage,
  ImageToSvgPage,
  ImagesToPdfPage,
  MergePdfsPage,
  NoiseReductionPage,
  OcrPdfPage,
  OfficeToPdfPage,
  P2pSharePage,
  WhiteboardPage,
  PassportPhotoPage,
  PageManagementToolPage,
  PdfToImagesPage,
  PdfToWordPage,
  PodcastEditorPage,
  PosBillingPage,
  ProtectPdfPage,
  RecentFilesPage,
  RemoveBackgroundPage,
  RemoveBlankPagesPage,
  RemoveImageMetadataPage,
  RemoveObjectPage,
  RemoveSilencePage,
  ResizeImagePage,
  RotatePdfPage,
  ScanDocumentPage,
  SignPdfPage,
  SpeechToTextPage,
  StarredPage,
  TextToPdfPage,
  LatexEditorPage,
  TrimAudioPage,
  UnlockPdfPage,
  UpscaleImagePage,
  VideoToGifPage,
  TrimVideoPage,
  MergeVideosPage,
  VideoEditorPage,
  ScreenRecorderPage,
  VideoSpeedPage,
  SocialResizePage,
  WorkflowBuilderPage,
  WorkflowStudioPage,
} from "./tool-pages"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { getStudio, isAvailable, tools } from "@/lib/registry"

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
  // Screenshot Studio is one editor, so its studio page opens it directly.
  if (route.kind === "studio" && route.studio === "design") return <DesignEditorPage route={route} />
  if (route.kind === "studio") return route.studio === "workflow" ? <WorkflowStudioPage /> : <StudioPage route={route} />
  if (route.path === "/recent-files") return <RecentFilesPage route={route} />
  if (route.path === "/starred") return <StarredPage route={route} />
  if (["/about", "/technical-blog", "/sponsor", "/donate"].includes(route.path)) return <ContentPage route={route} />
  if (route.path === "/tools/scan-document") return <ScanDocumentPage />
  if (route.path === "/tools/workflow-builder") return <WorkflowBuilderPage />
  if (route.path === "/tools/gst-invoice") return <GstInvoicePage route={route} />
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
  if (route.path === "/tools/latex-editor") return <LatexEditorPage route={route} />
  if (route.path === "/tools/edit-metadata") return <EditMetadataPage route={route} />
  if (route.path === "/tools/pdf-to-word") return <PdfToWordPage key={route.path} route={route} />
  if (route.path === "/tools/pdf-to-text") return <PdfToWordPage key={route.path} route={route} format="txt" />
  if (route.path === "/tools/office-to-pdf") return <OfficeToPdfPage route={route} />
  if (route.path === "/tools/p2p-share") return <P2pSharePage route={route} />
  if (route.path === "/tools/whiteboard") return <WhiteboardPage route={route} />
  if (route.path === "/tools/compress-image") return <CompressImagePage route={route} />
  if (route.path === "/tools/convert-image") return <ConvertImagePage route={route} />
  if (route.path === "/tools/resize-image") return <ResizeImagePage route={route} />
  if (route.path === "/tools/crop-image") return <CropImagePage route={route} />
  if (route.path === "/tools/rotate-image") return <RotateImagePage route={route} />
  if (route.path === "/tools/watermark-image") return <WatermarkImagePage route={route} />
  if (route.path === "/tools/photo-filters") return <PhotoFiltersPage route={route} />
  if (route.path === "/tools/remove-image-metadata") return <RemoveImageMetadataPage route={route} />
  if (route.path === "/tools/passport-photo") return <PassportPhotoPage route={route} />
  if (route.path === "/tools/collage") return <CollagePage route={route} />
  if (route.path === "/tools/device-mockups") return <DeviceMockupsPage route={route} />
  if (route.path === "/tools/image-to-svg") return <ImageToSvgPage route={route} />
  if (route.path === "/tools/image-editor") return <ImageEditorPage route={route} />
  if (route.path === "/tools/remove-background") return <RemoveBackgroundPage route={route} />
  if (route.path === "/tools/upscale-image") return <UpscaleImagePage route={route} />
  if (route.path === "/tools/remove-object") return <RemoveObjectPage route={route} />
  if (route.path === "/tools/compress-video") return <CompressVideoPage route={route} />
  if (route.path === "/tools/convert-video") return <ConvertVideoPage route={route} />
  if (route.path === "/tools/video-to-gif") return <VideoToGifPage route={route} />
  if (route.path === "/tools/extract-audio") return <ExtractAudioPage route={route} />
  if (route.path === "/tools/extract-frames") return <ExtractFramesPage route={route} />
  if (route.path === "/tools/speech-to-text") return <SpeechToTextPage route={route} />
  if (route.path === "/tools/auto-subtitles") return <AutoSubtitlesPage route={route} />
  if (route.path === "/tools/noise-reduction") return <NoiseReductionPage route={route} />
  if (route.path === "/tools/trim-video") return <TrimVideoPage route={route} />
  if (route.path === "/tools/merge-videos") return <MergeVideosPage route={route} />
  if (route.path === "/tools/video-speed") return <VideoSpeedPage route={route} />
  if (route.path === "/tools/mute-video") return <MuteVideoPage route={route} />
  if (route.path === "/tools/reverse-video") return <ReverseVideoPage route={route} />
  if (route.path === "/tools/loop-video") return <LoopVideoPage route={route} />
  if (route.path === "/tools/gif-to-video") return <GifToVideoPage route={route} />
  if (route.path === "/tools/social-resize-video") return <SocialResizePage route={route} />
  if (route.path === "/tools/compress-audio") return <CompressAudioPage route={route} />
  if (route.path === "/tools/trim-audio") return <TrimAudioPage route={route} />
  if (route.path === "/tools/remove-silence") return <RemoveSilencePage route={route} />
  if (route.path === "/tools/video-editor") return <VideoEditorPage route={route} />
  if (route.path === "/tools/screen-recorder") return <ScreenRecorderPage route={route} />
  if (route.path === "/tools/podcast-editor") return <PodcastEditorPage route={route} />
  if (route.path === "/tools/design-editor") return <DesignEditorPage route={route} />
  // Keyed by path so each page tool keeps its own files and settings.
  if (pageManagementPaths.has(route.path)) return <PageManagementToolPage key={route.path} route={route} />

  // A category page lists its working tools, then the planned ones, as the same cards as everywhere else.
  const categoryTools = route.kind === "hub" && route.id ? tools.filter((tool) => tool.category === route.id).sort((a, b) => Number(isAvailable(b)) - Number(isAvailable(a))) : []

  return (
    <PageContainer>
      {/* A category page reads like a small studio: its studio as the eyebrow and the same tool count. */}
      {route.kind === "hub" && route.studio ? (
        <PageHeader eyebrow={<><RegistryIcon name={getStudio(route.studio).icon} className="size-3.5" /> {getStudio(route.studio).name}</>} title={route.title} description={route.description}>
          <ToolCountPill working={categoryTools.filter(isAvailable).length} planned={categoryTools.filter((tool) => !isAvailable(tool)).length} />
        </PageHeader>
      ) : (
        <PageHeader eyebrow={route.section} title={route.title} description={route.description} />
      )}
      {categoryTools.length ? (
        <ul className={`mt-12 ${toolGridClassName}`}>
          {categoryTools.map((tool) => (
            <li key={tool.id}>
              <ToolCard name={tool.name} description={tool.description} icon={tool.icon} href={isAvailable(tool) ? tool.route : undefined} planned={!isAvailable(tool)} />
            </li>
          ))}
        </ul>
      ) : (
        <section className="placeholder-panel mt-12 flex min-h-80 flex-1 flex-col items-center justify-center rounded-2xl p-6 text-center" aria-labelledby="coming-soon-heading">
          <span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Hourglass className="size-4" aria-hidden="true" />
          </span>
          <h2 id="coming-soon-heading" className="mt-4 text-sm font-medium text-foreground">Coming soon</h2>
          <p className="mt-2 max-w-sm text-xs leading-5 text-muted-foreground">This part of HellYeah isn’t built yet, so there’s nothing to use here today.</p>
          <Link href="/dashboard" className="mt-5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent">Browse working tools</Link>
        </section>
      )}
    </PageContainer>
  )
}

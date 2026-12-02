"use client"

import dynamic from "next/dynamic"

// Every tool lives under the one [...slug] route. Imported directly, all of them would ship in that
// route's bundle, so each one is its own chunk and a page downloads only the tool it shows.
// They still render on the server, and Next preloads the chunk of the tool in the HTML.

export const DashboardContent = dynamic(() => import("@/features/dashboard/components/dashboard-page").then((m) => m.DashboardContent))
export const RecentFilesPage = dynamic(() => import("@/features/library/components/library-pages").then((m) => m.RecentFilesPage))
export const StarredPage = dynamic(() => import("@/features/library/components/library-pages").then((m) => m.StarredPage))
export const ScanDocumentPage = dynamic(() => import("@/features/scan/components/scan-document-page").then((m) => m.ScanDocumentPage))
export const WorkflowBuilderPage = dynamic(() => import("@/features/workflows/components/workflow-builder-page").then((m) => m.WorkflowBuilderPage))
export const GstInvoicePage = dynamic(() => import("@/features/gst-invoice/components/gst-invoice-page").then((m) => m.GstInvoicePage))
export const PosBillingPage = dynamic(() => import("@/features/pos-billing/components/pos-billing-page").then((m) => m.PosBillingPage))
export const GstFilingPrepPage = dynamic(() => import("@/features/gst-filing-prep/components/gst-filing-prep-page").then((m) => m.GstFilingPrepPage))
export const SignPdfPage = dynamic(() => import("@/features/sign-pdf/components/sign-pdf-page").then((m) => m.SignPdfPage))
export const ComparePdfsPage = dynamic(() => import("@/features/compare-pdfs/components/compare-pdfs-page").then((m) => m.ComparePdfsPage))
export const RemoveBlankPagesPage = dynamic(() => import("@/features/remove-blank-pages/components/remove-blank-pages-page").then((m) => m.RemoveBlankPagesPage))
export const MergePdfsPage = dynamic(() => import("@/features/merge-pdfs/components/merge-pdfs-page").then((m) => m.MergePdfsPage))
export const RotatePdfPage = dynamic(() => import("@/features/rotate-pdf/components/rotate-pdf-page").then((m) => m.RotatePdfPage))
export const ImagesToPdfPage = dynamic(() => import("@/features/images-to-pdf/components/images-to-pdf-page").then((m) => m.ImagesToPdfPage))
export const UnlockPdfPage = dynamic(() => import("@/features/unlock-pdf/components/unlock-pdf-page").then((m) => m.UnlockPdfPage))
export const ProtectPdfPage = dynamic(() => import("@/features/protect-pdf/components/protect-pdf-page").then((m) => m.ProtectPdfPage))
export const EditPdfPage = dynamic(() => import("@/features/edit-pdf/components/edit-pdf-page").then((m) => m.EditPdfPage))
export const PdfToImagesPage = dynamic(() => import("@/features/pdf-to-images/components/pdf-to-images-page").then((m) => m.PdfToImagesPage))
export const OcrPdfPage = dynamic(() => import("@/features/ocr-pdf/components/ocr-pdf-page").then((m) => m.OcrPdfPage))
export const TextToPdfPage = dynamic(() => import("@/features/text-to-pdf/components/text-to-pdf-page").then((m) => m.TextToPdfPage))
export const EditMetadataPage = dynamic(() => import("@/features/edit-metadata/components/edit-metadata-page").then((m) => m.EditMetadataPage))
export const PdfToWordPage = dynamic(() => import("@/features/pdf-to-word/components/pdf-to-word-page").then((m) => m.PdfToWordPage))
export const OfficeToPdfPage = dynamic(() => import("@/features/office-to-pdf/components/office-to-pdf-page").then((m) => m.OfficeToPdfPage))
export const P2pSharePage = dynamic(() => import("@/features/p2p-share/components/p2p-share-page").then((m) => m.P2pSharePage))
export const PageManagementToolPage = dynamic(() => import("@/features/page-management/components/page-management-tool-page").then((m) => m.PageManagementToolPage))
export const CompressImagePage = dynamic(() => import("@/features/image-tools/components/compress-image-page").then((m) => m.CompressImagePage))
export const ConvertImagePage = dynamic(() => import("@/features/image-tools/components/convert-image-page").then((m) => m.ConvertImagePage))
export const ResizeImagePage = dynamic(() => import("@/features/image-tools/components/resize-image-page").then((m) => m.ResizeImagePage))
export const CropImagePage = dynamic(() => import("@/features/image-tools/components/crop-image-page").then((m) => m.CropImagePage))
export const RemoveImageMetadataPage = dynamic(() => import("@/features/image-tools/components/remove-image-metadata-page").then((m) => m.RemoveImageMetadataPage))
export const PassportPhotoPage = dynamic(() => import("@/features/image-tools/components/passport-photo-page").then((m) => m.PassportPhotoPage))
export const CollagePage = dynamic(() => import("@/features/image-tools/components/collage-page").then((m) => m.CollagePage))
export const ImageToSvgPage = dynamic(() => import("@/features/image-tools/components/image-to-svg-page").then((m) => m.ImageToSvgPage))
export const ImageEditorPage = dynamic(() => import("@/features/image-editor/components/image-editor-page").then((m) => m.ImageEditorPage))

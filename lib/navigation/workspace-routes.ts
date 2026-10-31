export type WorkspaceRoute = {
  path: string
  title: string
  section: string
  description: string
  /** Shown in navigation, but nothing works here yet. */
  planned?: true
}

export const workspaceRoutes: WorkspaceRoute[] = [
  { path: "/dashboard", title: "Dashboard", section: "Workspace", description: "A clear view of your recent documents, activity, and favorite PDF tools." },
  { path: "/recent-files", title: "Recent files", section: "Workspace", description: "Pick up where you left off across your latest PDF projects.", planned: true },
  { path: "/starred", title: "Starred", section: "Workspace", description: "Keep important documents and frequently used tools close at hand.", planned: true },
  { path: "/tools/scan-workflow", title: "Scan & Workflow", section: "Tools", description: "Capture documents, run OCR, and automate repeatable PDF workflows." },
  { path: "/tools/scan-document", title: "Scan Document", section: "Scan & Workflow", description: "Turn photos and paper pages into one clean, private PDF." },
  { path: "/tools/workflow-builder", title: "Workflow Builder", section: "Scan & Workflow", description: "Build and save a repeatable sequence for your document tasks." },
  { path: "/tools/page-management", title: "Page Management", section: "Tools", description: "Merge, split, reorder, rotate, and organize pages with precision." },
  { path: "/tools/merge-pdfs", title: "Merge PDFs", section: "Page Management", description: "Combine multiple PDF files into one document in the order you choose." },
  { path: "/tools/compress-pdf", title: "Compress PDF", section: "Page Management", description: "Reduce PDF file size while keeping pages clear and readable." },
  { path: "/tools/split-pdf", title: "Split PDF", section: "Page Management", description: "Extract selected pages or separate a document into multiple PDFs." },
  { path: "/tools/alternate-mix", title: "Alternate & Mix", section: "Page Management", description: "Interleave pages from two PDFs in forward or reverse order." },
  { path: "/tools/pages-per-sheet", title: "Pages Per Sheet", section: "Page Management", description: "Arrange multiple PDF pages together on each output sheet." },
  { path: "/tools/flip-mirror", title: "Flip / Mirror", section: "Page Management", description: "Flip PDF pages horizontally or vertically." },
  { path: "/tools/organize-pages", title: "Organize Pages", section: "Page Management", description: "Reorder, duplicate, and remove pages before exporting." },
  { path: "/tools/rotate-pdf", title: "Rotate PDF", section: "Page Management", description: "Turn every page clockwise by 90°, 180° or 270° to fix its orientation." },
  { path: "/tools/crop-resize", title: "Crop & Resize", section: "Page Management", description: "Adjust page bounds, margins, and output dimensions." },
  { path: "/tools/pdf-to-zip", title: "PDF to ZIP", section: "Page Management", description: "Package PDF documents or extracted pages into one ZIP archive." },
  { path: "/tools/edit-annotate", title: "Edit & Annotate", section: "Tools", description: "Edit PDF content, add notes, highlight text, and collect feedback." },
  { path: "/tools/edit-pdf", title: "Edit PDF", section: "Edit & Annotate", description: "Annotate, highlight, comment, sign, fill forms and redact PDFs, all on this device." },
  { path: "/tools/create-convert-pdf", title: "Create & Convert to PDF", section: "Tools", description: "Build PDFs from documents, images, spreadsheets, and presentations." },
  { path: "/tools/office-to-pdf", title: "Office to PDF", section: "Create & Convert to PDF", description: "Turn Word, Excel, PowerPoint and OpenDocument files into PDFs, on this device." },
  { path: "/tools/images-to-pdf", title: "Images to PDF", section: "Create & Convert to PDF", description: "Turn photos and images into one PDF, one page per image, in the order you choose." },
  { path: "/tools/convert-other", title: "Convert to Other Formats", section: "Tools", description: "Export PDF content into editable, shareable file formats." },
  { path: "/tools/extract-images", title: "Export PDF Images", section: "Convert to Other Formats", description: "Save the photos and graphics embedded in a PDF as image files." },
  { path: "/tools/pdf-to-word", title: "PDF to Word", section: "Convert to Other Formats", description: "Turn a PDF's text into an editable Word document, with paragraphs and headings." },
  { path: "/tools/pdf-to-images", title: "PDF to Images", section: "Convert to Other Formats", description: "Turn PDF pages into PNG or JPG images at the resolution you choose." },
  { path: "/tools/security-privacy", title: "Security & Privacy", section: "Tools", description: "Protect, redact, sign, and securely share sensitive documents." },
  { path: "/tools/protect-pdf", title: "Protect PDF", section: "Security & Privacy", description: "Add a password with AES-256 encryption, and optionally limit printing, copying and editing." },
  { path: "/tools/unlock-pdf", title: "Unlock PDF", section: "Security & Privacy", description: "Remove a PDF’s password, or its printing and editing restrictions, on this device." },
  { path: "/tools/ai-tools", title: "AI Tools", section: "Tools", description: "Summarize, translate, extract, and understand long documents faster.", planned: true },
  { path: "/tools/business", title: "Business", section: "Tools", description: "Prepare professional documents and streamline team approvals." },
  { path: "/tools/gst-invoice", title: "GST Invoice", section: "Business", description: "Create polished GST invoices with clear tax and payment details." },
  { path: "/tools/pos-billing", title: "POS Billing", section: "Business", description: "Prepare fast, accurate point-of-sale bills for customers." },
  { path: "/tools/gst-filing-prep", title: "GST Filing Prep", section: "Business", description: "Organize invoice data and documents before filing GST returns." },
  { path: "/tools/collaborate-share", title: "Collaborate & Share", section: "Tools", description: "Review documents together and share the latest version with confidence.", planned: true },
  { path: "/technical-blog", title: "Technical Blog", section: "Resources", description: "Product notes, engineering stories, and practical PDF guides.", planned: true },
  { path: "/about", title: "About Hell Yeah PDF", section: "Resources", description: "Meet the ideas and people behind a better PDF workspace.", planned: true },
  { path: "/sponsor", title: "Sponsor a slot", section: "Support", description: "Reach focused document professionals inside Hell Yeah PDF.", planned: true },
  { path: "/donate", title: "Donate", section: "Support", description: "Support the continued development of fast, accessible PDF tools.", planned: true },
]

export function getWorkspaceRoute(pathname: string) {
  return workspaceRoutes.find((route) => route.path === pathname)
}

export function isPlannedPath(pathname: string) {
  return getWorkspaceRoute(pathname)?.planned === true
}

export function hubToolCount(pathname: string) {
  const route = getWorkspaceRoute(pathname)
  return route ? hubTools(route).length : 0
}

/** Working tools listed under a section hub such as Page Management. */
export function hubTools(route: WorkspaceRoute) {
  return workspaceRoutes.filter((item) => item.section === route.title && !item.planned)
}

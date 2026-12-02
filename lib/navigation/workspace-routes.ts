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
  { path: "/recent-files", title: "Recent files", section: "Workspace", description: "Files you downloaded recently, and the tools you used for them." },
  { path: "/starred", title: "Starred", section: "Workspace", description: "The tools you use most, one click away." },
  { path: "/tools/scan-workflow", title: "Scan & Workflow", section: "Tools", description: "Capture documents, run OCR, and automate repeatable PDF workflows." },
  { path: "/tools/scan-document", title: "Scan Document", section: "Scan & Workflow", description: "Turn photos and paper pages into one clean, private PDF." },
  { path: "/tools/ocr-pdf", title: "OCR PDF", section: "Scan & Workflow", description: "Make scanned PDFs searchable and copyable by reading their text on this device." },
  { path: "/tools/workflow-builder", title: "Workflow Builder", section: "Scan & Workflow", description: "Build and save a repeatable sequence for your document tasks." },
  { path: "/tools/page-management", title: "Page Management", section: "Tools", description: "Merge, split, reorder, rotate, and organize pages with precision." },
  { path: "/tools/merge-pdfs", title: "Merge PDFs", section: "Page Management", description: "Combine multiple PDF files into one document in the order you choose." },
  { path: "/tools/compress-pdf", title: "Compress PDF", section: "Page Management", description: "Reduce PDF file size while keeping pages clear and readable." },
  { path: "/tools/split-pdf", title: "Split PDF", section: "Page Management", description: "Extract selected pages or separate a document into multiple PDFs." },
  { path: "/tools/alternate-mix", title: "Alternate & Mix", section: "Page Management", description: "Interleave pages from two PDFs in forward or reverse order." },
  { path: "/tools/pages-per-sheet", title: "Pages Per Sheet", section: "Page Management", description: "Arrange multiple PDF pages together on each output sheet." },
  { path: "/tools/booklet", title: "Make a Booklet", section: "Page Management", description: "Arrange pages to print double-sided, fold in half and staple as a booklet." },
  { path: "/tools/add-blank-pages", title: "Add Blank Pages", section: "Page Management", description: "Insert blank pages at the start, the end, after chosen pages or every few pages." },
  { path: "/tools/split-pages-in-half", title: "Split Pages in Half", section: "Page Management", description: "Cut each page down the middle, such as a scanned two-page spread." },
  { path: "/tools/remove-blank-pages", title: "Remove Blank Pages", section: "Page Management", description: "Find empty pages, check them at a glance, and remove them." },
  { path: "/tools/flip-mirror", title: "Flip / Mirror", section: "Page Management", description: "Flip PDF pages horizontally or vertically." },
  { path: "/tools/organize-pages", title: "Organize Pages", section: "Page Management", description: "Reorder, duplicate, and remove pages before exporting." },
  { path: "/tools/rotate-pdf", title: "Rotate PDF", section: "Page Management", description: "Turn every page clockwise by 90°, 180° or 270° to fix its orientation." },
  { path: "/tools/crop-resize", title: "Crop & Resize", section: "Page Management", description: "Adjust page bounds, margins, and output dimensions." },
  { path: "/tools/pdf-to-zip", title: "PDF to ZIP", section: "Page Management", description: "Package PDF documents or extracted pages into one ZIP archive." },
  { path: "/tools/delete-pages", title: "Delete Pages", section: "Page Management", description: "Remove the pages you list and keep everything else." },
  { path: "/tools/extract-pages", title: "Extract Pages", section: "Page Management", description: "Save just the pages you choose as a new PDF." },
  { path: "/tools/reverse-pages", title: "Reverse Pages", section: "Page Management", description: "Put the pages in the opposite order." },
  { path: "/tools/duplex-collate", title: "Collate Two-Sided Scan", section: "Page Management", description: "Put a scan of all fronts then all backs back in front, back, front, back order." },
  { path: "/tools/combine-one-page", title: "Combine into One Page", section: "Page Management", description: "Join every page into one long page, top to bottom or side by side." },
  { path: "/tools/fix-page-size", title: "Fix Page Size", section: "Page Management", description: "Put every page on the same paper size, such as A4, without stretching." },
  { path: "/tools/rotate-custom", title: "Rotate by Any Angle", section: "Page Management", description: "Straighten a crooked scan or tilt pages by any number of degrees." },
  { path: "/tools/overlay-pdf", title: "Overlay PDFs", section: "Page Management", description: "Lay one PDF over or under another, such as a letterhead under a letter." },
  { path: "/tools/posterize-pdf", title: "Posterize PDF", section: "Page Management", description: "Split each page into tiles to print a poster on ordinary paper." },
  { path: "/tools/repair-pdf", title: "Repair PDF", section: "Page Management", description: "Recover a damaged PDF that won’t open or shows errors." },
  { path: "/tools/edit-annotate", title: "Edit & Annotate", section: "Tools", description: "Edit PDF content, add notes, highlight text, and collect feedback." },
  { path: "/tools/edit-pdf", title: "Edit PDF", section: "Edit & Annotate", description: "Annotate, highlight, comment, sign, fill forms and redact PDFs, all on this device." },
  { path: "/tools/add-watermark", title: "Add Watermark", section: "Edit & Annotate", description: "Write text such as DRAFT or CONFIDENTIAL across your pages." },
  { path: "/tools/page-numbers", title: "Page Numbers", section: "Edit & Annotate", description: "Number your pages in the position and style you choose." },
  { path: "/tools/header-footer", title: "Header & Footer", section: "Edit & Annotate", description: "Add running text, page numbers, dates and file names to every page." },
  { path: "/tools/bates-numbering", title: "Bates Numbering", section: "Edit & Annotate", description: "Stamp pages with unique, zero-padded numbers for legal review." },
  { path: "/tools/sign-pdf", title: "Sign PDF", section: "Edit & Annotate", description: "Type, draw or upload your signature and place it anywhere on the pages." },
  { path: "/tools/compare-pdfs", title: "Compare PDFs", section: "Edit & Annotate", description: "See what changed between two versions of a document: words, pictures and layout." },
  { path: "/tools/grayscale-pdf", title: "Grayscale PDF", section: "Edit & Annotate", description: "Turn colour pages black and white for printing, with the text kept." },
  { path: "/tools/invert-colors", title: "Invert Colours", section: "Edit & Annotate", description: "Swap light and dark, such as white text on black for reading at night." },
  { path: "/tools/flatten-pdf", title: "Flatten PDF", section: "Edit & Annotate", description: "Make filled forms and annotations a permanent part of the page." },
  { path: "/tools/background-color", title: "Background Colour", section: "Edit & Annotate", description: "Give your pages a coloured background, behind the text and pictures." },
  { path: "/tools/page-labels", title: "Page Labels", section: "Edit & Annotate", description: "Number pages like a book in PDF viewers: i, ii, iii for the preface, then 1, 2, 3." },
  { path: "/tools/remove-annotations", title: "Remove Annotations", section: "Edit & Annotate", description: "Strip comments, highlights, drawings and stamps from a PDF." },
  { path: "/tools/create-convert-pdf", title: "Create & Convert to PDF", section: "Tools", description: "Build PDFs from documents, images, spreadsheets, and presentations." },
  { path: "/tools/text-to-pdf", title: "Text to PDF", section: "Create & Convert to PDF", description: "Turn plain text or a .txt or .md file into a clean PDF." },
  { path: "/tools/office-to-pdf", title: "Office to PDF", section: "Create & Convert to PDF", description: "Turn Word, Excel, PowerPoint and OpenDocument files into PDFs, on this device." },
  { path: "/tools/images-to-pdf", title: "Images to PDF", section: "Create & Convert to PDF", description: "Turn photos and images into one PDF, one page per image, in the order you choose." },
  { path: "/tools/convert-other", title: "Convert to Other Formats", section: "Tools", description: "Export PDF content into editable, shareable file formats." },
  { path: "/tools/extract-images", title: "Export PDF Images", section: "Convert to Other Formats", description: "Save the photos and graphics embedded in a PDF as image files." },
  { path: "/tools/pdf-to-text", title: "PDF to Text", section: "Convert to Other Formats", description: "Save a PDF's text as a plain .txt file, with its paragraphs kept." },
  { path: "/tools/pdf-to-word", title: "PDF to Word", section: "Convert to Other Formats", description: "Turn a PDF's text into an editable Word document, with paragraphs and headings." },
  { path: "/tools/pdf-to-images", title: "PDF to Images", section: "Convert to Other Formats", description: "Turn PDF pages into PNG or JPG images at the resolution you choose." },
  { path: "/tools/security-privacy", title: "Security & Privacy", section: "Tools", description: "Protect, redact, sign, and securely share sensitive documents." },
  { path: "/tools/protect-pdf", title: "Protect PDF", section: "Security & Privacy", description: "Add a password with AES-256 encryption, and optionally limit printing, copying and editing." },
  { path: "/tools/edit-metadata", title: "Edit Metadata", section: "Security & Privacy", description: "View, change or remove a PDF’s title, author and other hidden details." },
  { path: "/tools/unlock-pdf", title: "Unlock PDF", section: "Security & Privacy", description: "Remove a PDF’s password, or its printing and editing restrictions, on this device." },
  { path: "/tools/ai-tools", title: "AI Tools", section: "Tools", description: "Summarize, translate, extract, and understand long documents faster.", planned: true },
  { path: "/tools/business", title: "Business", section: "Tools", description: "Prepare professional documents and streamline team approvals." },
  { path: "/tools/gst-invoice", title: "GST Invoice", section: "Business", description: "Create polished GST invoices with clear tax and payment details." },
  { path: "/tools/pos-billing", title: "POS Billing", section: "Business", description: "Prepare fast, accurate point-of-sale bills for customers." },
  { path: "/tools/gst-filing-prep", title: "GST Filing Prep", section: "Business", description: "Organize invoice data and documents before filing GST returns." },
  { path: "/tools/collaborate-share", title: "Collaborate & Share", section: "Tools", description: "Send documents to other people and devices, privately." },
  { path: "/tools/p2p-share", title: "P2P File Share", section: "Collaborate & Share", description: "Send any file straight to another device, browser to browser. Nothing is uploaded." },
  { path: "/technical-blog", title: "Technical Blog", section: "Resources", description: "Product notes, engineering stories, and practical PDF guides." },
  { path: "/about", title: "About Hell Yeah PDF", section: "Resources", description: "Meet the ideas and people behind a better PDF workspace." },
  { path: "/sponsor", title: "Sponsor a slot", section: "Support", description: "Reach focused document professionals inside Hell Yeah PDF." },
  { path: "/donate", title: "Donate", section: "Support", description: "Support the continued development of fast, accessible PDF tools." },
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

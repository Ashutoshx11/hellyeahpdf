export type WorkspaceRoute = {
  path: string
  title: string
  section: string
  description: string
}

export const workspaceRoutes: WorkspaceRoute[] = [
  { path: "/dashboard", title: "Dashboard", section: "Workspace", description: "A clear view of your recent documents, activity, and favorite PDF tools." },
  { path: "/recent-files", title: "Recent files", section: "Workspace", description: "Pick up where you left off across your latest PDF projects." },
  { path: "/starred", title: "Starred", section: "Workspace", description: "Keep important documents and frequently used tools close at hand." },
  { path: "/tools/scan-workflow", title: "Scan & Workflow", section: "Tools", description: "Capture documents, run OCR, and automate repeatable PDF workflows." },
  { path: "/tools/page-management", title: "Page Management", section: "Tools", description: "Merge, split, reorder, rotate, and organize pages with precision." },
  { path: "/tools/edit-annotate", title: "Edit & Annotate", section: "Tools", description: "Edit PDF content, add notes, highlight text, and collect feedback." },
  { path: "/tools/create-convert-pdf", title: "Create & Convert to PDF", section: "Tools", description: "Build PDFs from documents, images, spreadsheets, and presentations." },
  { path: "/tools/convert-other", title: "Convert to Other Formats", section: "Tools", description: "Export PDF content into editable, shareable file formats." },
  { path: "/tools/security-privacy", title: "Security & Privacy", section: "Tools", description: "Protect, redact, sign, and securely share sensitive documents." },
  { path: "/tools/ai-tools", title: "AI Tools", section: "Tools", description: "Summarize, translate, extract, and understand long documents faster." },
  { path: "/tools/business", title: "Business", section: "Tools", description: "Prepare professional documents and streamline team approvals." },
  { path: "/tools/collaborate-share", title: "Collaborate & Share", section: "Tools", description: "Review documents together and share the latest version with confidence." },
  { path: "/technical-blog", title: "Technical Blog", section: "Resources", description: "Product notes, engineering stories, and practical PDF guides." },
  { path: "/about", title: "About Hell Yeah PDF", section: "Resources", description: "Meet the ideas and people behind a better PDF workspace." },
  { path: "/sponsor", title: "Sponsor a slot", section: "Support", description: "Reach focused document professionals inside Hell Yeah PDF." },
  { path: "/donate", title: "Donate", section: "Support", description: "Support the continued development of fast, accessible PDF tools." },
]

export function getWorkspaceRoute(pathname: string) {
  return workspaceRoutes.find((route) => route.path === pathname)
}

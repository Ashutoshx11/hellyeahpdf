"use client"

import * as React from "react"
import { Download, FilePen, LoaderCircle, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { takeHandedOffFile } from "@/lib/workspace/open-file"

import { EDITOR_ASSETS, PDFIUM_BYTES } from "../model/editor-assets"
import { warmUpSoon } from "@/lib/workspace/warm-up"
import { editorTheme } from "../model/editor-theme"
import { typicalPageZoom } from "../model/opening-view"
import { createRedactionTracker } from "../model/redaction-tracker"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone } from "@/components/workspace/tool-kit"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"


/** How much of PDFium has arrived (0–1), or null before the download starts and once it's done or failed. */
let engineProgress: number | null = null
const engineListeners = new Set<() => void>()
function setEngineProgress(value: number | null) {
  engineProgress = value
  for (const listener of engineListeners) listener()
}
const subscribeEngine = (listener: () => void) => { engineListeners.add(listener); return () => { engineListeners.delete(listener) } }
const useEngineProgress = () => React.useSyncExternalStore(subscribeEngine, () => engineProgress, () => null)

/**
 * Downloads the editor's code and PDFium (about 2 MB) into the browser cache, counting the bytes so the loading
 * screen can show how far it has got. The editor's own request for PDFium then comes from the cache. Once per visit.
 */
function warmUpEditor() {
  void import("@embedpdf/snippet").catch(() => {})
  void (async () => {
    try {
      const response = await fetch(`${EDITOR_ASSETS}/pdfium.wasm`)
      // The header gives the compressed size; the stream counts decompressed bytes, so use the known file size.
      const total = PDFIUM_BYTES
      const reader = response.body?.getReader()
      if (!reader) { await response.arrayBuffer(); return }
      let received = 0
      setEngineProgress(0)
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        setEngineProgress(Math.min(0.99, received / total))
      }
    } catch { /* the editor's own load reports problems */ } finally {
      setEngineProgress(null)
    }
  })()
}

/** The loading screen: how much of the editor engine has downloaded, then "Starting…" while it opens the file. */
function EditorLoading() {
  const progress = useEngineProgress()
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background text-[13px]/[18px] text-muted-foreground" role="status">
      <span className="flex items-center gap-2"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{progress === null ? "Opening your PDF…" : `Downloading the editor… ${Math.round(progress * 100)}%`}</span>
      {progress !== null && (
        <>
          <span className="h-1 w-48 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-foreground/70 transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} /></span>
          <span className="text-[11px] text-muted-foreground/80">About 2 MB, only the first time. After that it opens straight away.</span>
        </>
      )}
    </div>
  )
}

// Minimal views of the EmbedPDF plugins this screen calls.
type Task<T> = { toPromise(): Promise<T> }
type Unsubscribe = () => void
type RedactionPlugin = {
  getState(): { pendingCount: number }
  commitAllPending(): Task<boolean>
  onPendingChange(listener: (event: { documentId: string; pending: Record<number, Array<{ id: string; text?: string }>> }) => void): Unsubscribe
  onRedactionEvent(listener: (event: { type: string; documentId: string; id?: string }) => void): Unsubscribe
}
type ScrollPlugin = {
  getPageGap(): number
  onLayoutReady(listener: (event: { documentId: string; isInitial: boolean }) => void): Unsubscribe
  forDocument(documentId: string): {
    getSpreadPagesWithRotatedSize(): Array<Array<{ rotatedSize: { width: number } }>>
    scrollToPage(options: { pageNumber: number; pageCoordinates?: { x: number; y: number }; alignX?: number; alignY?: number; behavior?: ScrollBehavior }): void
  }
}
type ViewportPlugin = { getViewportGap(): number; forDocument(documentId: string): { getMetrics(): { clientWidth: number } } }
type ZoomPlugin = { forDocument(documentId: string): { requestZoom(level: number): void } }
type Registry = { getPlugin(name: string): { provides(): unknown } | null }
type Viewer = HTMLElement & { registry: Promise<Registry>; setTheme(theme: { preference: "light" | "dark" } & typeof editorTheme): void }

function subscribeToTheme(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}
const isDark = () => document.documentElement.classList.contains("dark")

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

export function EditPdfPage({ route }: { route: WorkspaceRoute }) {
  const [file, setFile] = useToolMemory<File | null>("edit-pdf:file", null)
  const [status, setStatus] = React.useState<"idle" | "reading" | "loading" | "ready" | "saving">("idle")
  const [pendingCount, setPendingCount] = React.useState(0)
  const [signed, setSigned] = React.useState<{ file: File; count: number } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const dark = React.useSyncExternalStore(subscribeToTheme, isDark, () => true)
  const hostRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const viewerRef = React.useRef<Viewer | null>(null)
  const registryRef = React.useRef<Registry | null>(null)
  const documentIdRef = React.useRef<string | null>(null)
  const trackerRef = React.useRef(createRedactionTracker())
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  // Its own worker, so counting signatures can never collide with a download's scrub job on clientRef.
  const signatureClientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => { clientRef.current?.dispose(); signatureClientRef.current?.dispose() }, [])
  React.useEffect(() => { viewerRef.current?.setTheme({ preference: dark ? "dark" : "light", ...editorTheme }) }, [dark])

  // While the page waits for a file, download the editor and PDFium into the browser cache so opening is quicker.
  React.useEffect(() => warmUpSoon(warmUpEditor), [])

  // Mount EmbedPDF (PDFium in a worker) for the chosen file; removing the element tears it down.
  React.useEffect(() => {
    const host = hostRef.current
    if (!file || !host) return
    let cancelled = false
    const unsubscribers: Unsubscribe[] = []
    trackerRef.current = createRedactionTracker()
    setStatus("loading")
    void (async () => {
      try {
        const { default: EmbedPDF } = await import("@embedpdf/snippet")
        if (cancelled) return
        // PDFium runs in a blob: worker, where site-relative paths don't resolve, so URLs must be absolute.
        const assets = new URL(EDITOR_ASSETS, window.location.origin).href
        const viewer = EmbedPDF.init({
          type: "container",
          target: host,
          worker: true,
          wasmUrl: `${assets}/pdfium.wasm`,
          // Everything is served from this site: no CDN fonts, Google Fonts or remote stamp manifests.
          fontFallback: { baseUrl: `${assets}/fonts`, fonts: {}, defaultFont: "NotoSans-Regular.ttf" },
          fonts: { ui: null, signature: null },
          stamp: { manifests: [] },
          theme: { preference: isDark() ? "dark" : "light", ...editorTheme },
          tabBar: "never",
          // Opening, exporting and protecting go through this page so downloads are redaction-safe.
          disabledCategories: ["document-open", "document-close", "document-export", "document-protect"],
          export: { defaultFileName: `${stem(file.name)}-edited.pdf` },
        }) as unknown as Viewer | undefined
        if (!viewer) throw new Error("The editor could not start in this browser.")
        viewerRef.current = viewer
        const registry = await viewer.registry
        if (cancelled) return
        registryRef.current = registry

        const redaction = registry.getPlugin("redaction")?.provides() as RedactionPlugin | undefined
        if (redaction) {
          unsubscribers.push(redaction.onPendingChange((event) => {
            trackerRef.current.record({ kind: "pending", documentId: event.documentId, pending: event.pending })
            setPendingCount(Object.values(event.pending).reduce((sum, marks) => sum + marks.length, 0))
          }))
          unsubscribers.push(redaction.onRedactionEvent((event) => {
            if (event.type === "remove" && event.id) trackerRef.current.record({ kind: "removed", documentId: event.documentId, id: event.id })
            if (event.type === "clear") trackerRef.current.record({ kind: "cleared", documentId: event.documentId })
          }))
        }

        // A PDF with one extremely wide page opens at a zoom that suits its other pages, on page 1.
        const scroll = registry.getPlugin("scroll")?.provides() as ScrollPlugin | undefined
        const viewport = registry.getPlugin("viewport")?.provides() as ViewportPlugin | undefined
        const zoom = registry.getPlugin("zoom")?.provides() as ZoomPlugin | undefined
        if (scroll && viewport && zoom) {
          unsubscribers.push(scroll.onLayoutReady((event) => {
            if (!event.isInitial) return
            const pages = scroll.forDocument(event.documentId)
            const spreads = pages.getSpreadPagesWithRotatedSize()
            const widths = spreads.map((spread) => spread.reduce((sum, page, index) => sum + page.rotatedSize.width + (index ? scroll.getPageGap() : 0), 0))
            const level = typicalPageZoom(widths, viewport.forDocument(event.documentId).getMetrics().clientWidth - 2 * viewport.getViewportGap())
            if (level === null) return
            zoom.forDocument(event.documentId).requestZoom(level)
            // The top middle of page 1 goes to the top middle of the viewer.
            const middle = (spreads[0]?.[0]?.rotatedSize.width ?? 0) / 2
            requestAnimationFrame(() => pages.scrollToPage({ pageNumber: 1, pageCoordinates: { x: middle, y: 0 }, alignX: 50, alignY: 0, behavior: "instant" }))
          }))
        }

        const manager = registry.getPlugin("document-manager")?.provides() as {
          openDocumentBuffer(options: { buffer: ArrayBuffer; name: string; autoActivate: boolean }): unknown
          onDocumentOpened(listener: (event: { id: string }) => void): Unsubscribe
        }
        unsubscribers.push(manager.onDocumentOpened((event) => { documentIdRef.current = event.id; if (!cancelled) setStatus("ready") }))
        manager.openDocumentBuffer({ buffer: await file.arrayBuffer(), name: file.name, autoActivate: true })
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "The editor could not open this PDF.")
          setStatus("idle")
        }
      }
    })()
    return () => {
      cancelled = true
      unsubscribers.forEach((unsubscribe) => unsubscribe())
      viewerRef.current = null
      registryRef.current = null
      documentIdRef.current = null
      host.replaceChildren()
    }
  }, [file])

  // The count is derived from the file itself, so it also holds for a file restored after a reload.
  React.useEffect(() => {
    if (!file) return
    let stale = false
    const client = (signatureClientRef.current ??= new PdfWorkerClient())
    client.cancel()
    client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.inspect", sources: [{ id: "edited", file }] })
      .then((result) => {
        const inspection = result.operation === "pdf.inspect" ? result.inspections[0] : null
        if (!stale && inspection?.status === "ready") setSigned({ file, count: inspection.signatures })
      })
      .catch(() => {})
    return () => { stale = true }
  }, [file])

  const signatures = signed?.file === file ? signed.count : 0

  // A PDF picked from the toolbar's + button lands here.
  React.useEffect(() => {
    const handed = takeHandedOffFile()
    if (handed) void choose([handed])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function choose(list: FileList | File[]) {
    const picked = Array.from(list).at(-1)
    if (!picked || status === "reading" || status === "saving") return
    setError(null)
    setNotice(null)
    const incoming = [{ id: crypto.randomUUID(), file: picked }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setStatus("reading")
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      // Locked PDFs are unlocked once here, so the editor gets a readable copy.
      const outcome = await inspectAndUnlock((job) => client.run(job), incoming, ask)
      if (outcome.failed.length) { setError(outcome.failed[0].error.message); setStatus(file ? "ready" : "idle"); return }
      if (!outcome.ready[0]) { setStatus(file ? "ready" : "idle"); return }
      if (outcome.unlocked.length) setNotice(`Unlocked “${picked.name}”.`)
      setPendingCount(0)
      setFile(outcome.ready[0].file)
    } catch (caught) {
      setError(documentError(caught).message)
      setStatus(file ? "ready" : "idle")
    }
  }

  async function save() {
    const registry = registryRef.current
    const documentId = documentIdRef.current
    if (!registry || !documentId || !file || status !== "ready") return
    setStatus("saving")
    setError(null)
    try {
      const redaction = registry.getPlugin("redaction")?.provides() as RedactionPlugin | undefined
      // Never download with marks that look redacted but aren't: apply them first, and stop if any fail.
      if (redaction && redaction.getState().pendingCount > 0) {
        await redaction.commitAllPending().toPromise()
        if (redaction.getState().pendingCount > 0) throw new Error("Some redaction marks couldn’t be applied, so nothing was downloaded. Apply or remove them, then try again.")
      }
      const exporter = registry.getPlugin("export")?.provides() as { saveAsCopy(): Task<ArrayBuffer> }
      let output = new File([await exporter.saveAsCopy().toPromise()], `${stem(file.name)}-edited.pdf`, { type: "application/pdf" })

      const terms = trackerRef.current.appliedTexts(documentId)
      if (terms.length) {
        // PDFium removed the words from the page; this also removes them from comments, metadata and bookmarks.
        const client = (clientRef.current ??= new PdfWorkerClient())
        const result = await client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.scrub-text", terms, sources: [{ id: "edited", file: output }] })
        if (result.operation !== "pdf.scrub-text") throw new Error("The cleaned PDF couldn’t be produced. Nothing was downloaded.")
        output = new File([result.artifact.blob], output.name, { type: "application/pdf" })
      }
      downloadPdfArtifact(output, output.name)
      const unsigned = signatures === 1 ? " Its digital signature doesn’t apply to this copy." : signatures > 1 ? " Its digital signatures don’t apply to this copy." : ""
      setNotice((terms.length ? "Downloaded. Redacted text was removed from the pages and from comments, metadata and bookmarks." : "Downloaded your edited PDF.") + unsigned)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
    } finally {
      setStatus("ready")
    }
  }

  const busy = status === "reading" || status === "loading" || status === "saving"

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} wide>
      {dialog}

      <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Choose a PDF to edit" onChange={(event) => { if (event.target.files) void choose(event.target.files); event.target.value = "" }} />

      {file ? (
        <div className="mt-8 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/70 p-2">
          <span className="flex min-w-0 flex-1 items-center gap-2 px-2 text-[13px]/[18px] font-medium"><FilePen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{file.name}</span></span>
          {pendingCount > 0 && <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">{pendingCount} redaction{pendingCount === 1 ? "" : "s"} not applied yet</span>}
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background/40 px-3 text-[12px]/[16px] font-semibold hover:bg-accent disabled:opacity-40">
            <RefreshCw className="size-3.5" aria-hidden="true" /> Open another PDF
          </button>
          <ActionButton size="md" onClick={() => void save()} disabled={status !== "ready"}>
            {status === "saving" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
            {status === "saving" ? "Saving…" : pendingCount > 0 ? "Apply redactions & download" : "Download edited PDF"}
          </ActionButton>
        </div>
      ) : null}

      {file && signatures > 0 && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-[11px] leading-5 text-amber-700 dark:text-amber-300" role="note">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">This PDF is digitally signed</p>
            <p>{signatures === 1
              ? "Any copy you download from here, even with no changes, no longer matches its digital signature, so PDF readers will show it as invalid. Keep the original file for anything that relies on the signature."
              : `Any copy you download from here, even with no changes, no longer matches its ${signatures} digital signatures, so PDF readers will show them as invalid. Keep the original file for anything that relies on the signatures.`}</p>
          </div>
        </div>
      )}

      {(error || notice) && <p className={`mt-3 rounded-xl border px-3 py-2 text-[11px] ${error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-primary/20 bg-primary/[0.06] text-muted-foreground"}`} role={error ? "alert" : "status"}>{error ?? notice}</p>}

      {file ? (
        <div className="relative mt-3 h-[calc(100vh-260px)] min-h-[560px] overflow-hidden rounded-2xl border border-border bg-background">
          {status === "loading" && <EditorLoading />}
          <div ref={hostRef} className="h-full w-full" data-testid="pdf-editor" />
        </div>
      ) : (
        <div className="mt-8 grid items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_320px]">
          <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="edit-file-heading">
            <h2 id="edit-file-heading" className="text-[13px]/[18px] font-medium">Your PDF</h2>
            <DropZone className="mt-4" title="Drop a PDF to edit" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={status === "reading"} busyTitle="Reading your PDF…" onChoose={() => inputRef.current?.click()} onFiles={(list) => void choose(list)} />
          </section>
          <InspectorPanel className="text-[12px] leading-5 text-muted-foreground">
            <InspectorHeader icon={<FilePen aria-hidden="true" />} eyebrow="Edit & annotate" title="What you can do" />
            <ul className="mt-5 list-disc space-y-1.5 border-t border-border pt-5 pl-4">
              <li>Highlight, underline and strike out text; add comments and free text.</li>
              <li>Draw shapes, lines and ink; add images and your signature.</li>
              <li>Fill in PDF forms.</li>
              <li>Redact text or areas. Download applies every redaction and removes the hidden words from comments, metadata and bookmarks too.</li>
            </ul>
            <div className="mt-4 flex items-start gap-2 border-t border-border pt-3 text-[11px] leading-4">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Runs on the open-source EmbedPDF editor and Google’s PDFium engine, entirely in this tab. Nothing is uploaded.
            </div>
          </InspectorPanel>
        </div>
      )}
    </ToolPage>
  )
}

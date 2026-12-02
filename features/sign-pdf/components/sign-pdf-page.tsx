"use client"

import "@fontsource/dancing-script/latin-400.css"
import "@fontsource/caveat/latin-400.css"

import * as React from "react"
import { Check, ChevronLeft, ChevronRight, Copy, Download, Eraser, FileText, LoaderCircle, LockKeyhole, PenLine, ShieldCheck, Trash2, Type, Upload, X } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources, type PlacedImage } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { openPdfPreview } from "@/lib/document-runtime/preview/pdf-preview"
import type { PreviewDocument } from "@/lib/document-runtime/preview/contracts"
import { INK_COLOURS, SIGNATURE_FONTS, trimmedPng, typedSignature, uploadedSignature, type SignatureFont, type SignaturePicture } from "@/lib/document-runtime/sign/signature-image"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Signature = SignaturePicture & { id: string }
/** A signature on a page; the box is left, top, width, height as fractions of the page as shown. */
type Placement = { id: string; signatureId: string; pageIndex: number; box: [number, number, number, number] }
type Result = { blob: Blob; fileName: string; count: number }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

function useObjectUrl(blob: Blob | undefined) {
  const url = React.useMemo(() => (blob ? URL.createObjectURL(blob) : ""), [blob])
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

/** Keeps a preview of the PDF open while the page is shown. */
function usePreview(file: File | undefined) {
  const [state, setState] = React.useState<{ file: File; preview: PreviewDocument } | null>(null)
  React.useEffect(() => {
    if (!file) return
    const task = openPdfPreview(file)
    task.ready.then((preview) => setState({ file, preview })).catch(() => undefined)
    return () => task.dispose()
  }, [file])
  return state && state.file === file ? state.preview : null
}

export function SignPdfPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("sign-pdf:source", null)
  const [signatures, setSignatures] = useToolMemory<Signature[]>("sign-pdf:signatures", [])
  const [selected, setSelected] = useToolMemory<string | null>("sign-pdf:selected", null)
  const [placements, setPlacements] = useToolMemory<Placement[]>("sign-pdf:placements", [])
  const [pageIndex, setPageIndex] = useToolMemory("sign-pdf:page", 0)
  const [result, setResult] = useToolMemory<Result | null>("sign-pdf:result", null)
  const [active, setActive] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<"reading" | "signing" | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()
  const preview = usePreview(source?.file)

  React.useEffect(() => () => clientRef.current?.dispose(), [])
  const client = () => (clientRef.current ??= new PdfWorkerClient())
  const pageCount = source?.pageCount ?? 0
  const page = clamp(pageIndex, 0, Math.max(0, pageCount - 1))
  const current = signatures.find((signature) => signature.id === selected) ?? null

  function changePlacements(update: (list: Placement[]) => Placement[]) {
    setResult(null)
    setPlacements(update)
  }

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const worker = client()
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) {
        setSource(outcome.ready[0])
        setPlacements([])
        setPageIndex(0)
        setResult(null)
      }
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  function addSignature(picture: SignaturePicture) {
    const signature = { ...picture, id: crypto.randomUUID() }
    // Keep up to six, dropping the oldest ones that aren't on the document; placed ones always stay.
    setSignatures((list) => {
      const kept = [signature, ...list]
      for (let index = kept.length - 1; kept.length > 6 && index > 0; index -= 1) {
        if (!placements.some((placement) => placement.signatureId === kept[index].id)) kept.splice(index, 1)
      }
      return kept
    })
    setSelected(signature.id)
  }

  /** Puts the chosen signature on the page, centred where the page was clicked, 28% of the page wide. */
  function place(x: number, y: number, aspect: number) {
    if (!current) return
    const width = 0.28
    const height = width * aspect * (current.height / current.width)
    const placement: Placement = { id: crypto.randomUUID(), signatureId: current.id, pageIndex: page, box: [clamp(x - width / 2, 0, 1 - width), clamp(y - height / 2, 0, 1 - height), width, height] }
    changePlacements((list) => [...list, placement])
    setActive(placement.id)
  }

  /**
   * Copies a signature to every other page at the same size in points and the same distance from the
   * page's left and bottom edges, so it isn't stretched on pages of another size or orientation.
   */
  async function copyToEveryPage(placement: Placement) {
    if (!preview) return
    const sizes = await Promise.all(Array.from({ length: pageCount }, (_, index) => preview.pageSize(index + 1)))
    const from = sizes[placement.pageIndex]
    const [left, top, width, height] = placement.box
    const [points, tall, fromLeft, fromBottom] = [width * from.width, height * from.height, left * from.width, (1 - top - height) * from.height]
    changePlacements((list) => [
      ...list,
      ...sizes.flatMap((size, index) => {
        if (index === placement.pageIndex || list.some((item) => item.pageIndex === index && item.signatureId === placement.signatureId)) return []
        const scale = Math.min(1, size.width / points, size.height / tall)
        const [w, h] = [(points * scale) / size.width, (tall * scale) / size.height]
        const box: Placement["box"] = [clamp(fromLeft / size.width, 0, 1 - w), clamp(1 - fromBottom / size.height - h, 0, 1 - h), w, h]
        return [{ ...placement, id: crypto.randomUUID(), pageIndex: index, box }]
      }),
    ])
  }

  async function sign() {
    if (!source || !placements.length || busy) return
    setBusy("signing")
    setError(null)
    try {
      const images: PlacedImage[] = signatures.flatMap((signature) => {
        const used = placements.filter((placement) => placement.signatureId === signature.id)
        return used.length ? [{ png: signature.png, placements: used.map(({ pageIndex, box }) => ({ pageIndex, box })) }] : []
      })
      const response = await client().run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.place-images", images, sources: [{ id: source.id, file: source.file }] })
      if (!("artifact" in response)) throw new Error("The PDF couldn’t be signed.")
      const made = { blob: response.artifact.blob, fileName: response.artifact.fileName, count: placements.length }
      setResult(made)
      downloadPdfArtifact(made.blob, made.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  const onPage = placements.filter((placement) => placement.pageIndex === page)
  const pagesSigned = new Set(placements.map((placement) => placement.pageIndex)).size

  return (
    <div className="mx-auto min-h-full w-full max-w-[1280px] px-5 py-8 sm:px-7">
      {dialog}
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.05em] text-foreground sm:text-4xl">{route.title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Files stay on this device
        </span>
      </header>

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl p-4" aria-label="Your PDF">
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF to sign" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{source.file.name}</span>
                <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
                <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setPlacements([]); setResult(null) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </div>
              <div className="mt-3 flex items-center justify-center gap-3 text-xs">
                <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => { setPageIndex(page - 1); setActive(null) }} className="flex size-8 items-center justify-center rounded-lg border border-border hover:bg-accent disabled:opacity-30"><ChevronLeft className="size-4" aria-hidden="true" /></button>
                <span aria-live="polite">Page {page + 1} of {pageCount}</span>
                <button type="button" aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => { setPageIndex(page + 1); setActive(null) }} className="flex size-8 items-center justify-center rounded-lg border border-border hover:bg-accent disabled:opacity-30"><ChevronRight className="size-4" aria-hidden="true" /></button>
              </div>
              <PageCanvas
                preview={preview}
                page={page}
                placements={onPage}
                signatures={signatures}
                active={active}
                canPlace={Boolean(current)}
                onPlace={place}
                onSelect={setActive}
                onMove={(id, box) => changePlacements((list) => list.map((item) => item.id === id ? { ...item, box } : item))}
                onRemove={(id) => { changePlacements((list) => list.filter((item) => item.id !== id)); setActive(null) }}
                onCopy={(id) => { const placement = placements.find((item) => item.id === id); if (placement) void copyToEveryPage(placement) }}
              />
              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                {current ? "Click the page to put your signature there. Drag it to move it, or its corner to resize it." : <><span className="lg:hidden">Create a signature above, then tap the page to place it.</span><span className="hidden lg:inline">Create a signature on the right, then click the page to place it.</span></>}
              </p>
            </>
          ) : (
            <button type="button" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void addFile(event.dataTransfer.files) }}
              className="group flex min-h-[420px] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-background/20 px-6 text-center hover:border-primary/50 hover:bg-primary/[0.025]">
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                {busy === "reading" ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}
              </span>
              <span className="mt-5 text-base font-medium text-foreground">{busy === "reading" ? "Reading your PDF…" : "Drop the PDF to sign here"}</span>
              <span className="mt-2 text-sm text-muted-foreground">or choose one from this device</span>
            </button>
          )}
        </section>

        <aside className="order-first h-fit space-y-4 rounded-3xl lg:order-none border border-border bg-card/70 p-4 shadow-sm lg:sticky lg:top-4">
          <SignatureMaker onCreate={addSignature} />

          {signatures.length > 0 && (
            <fieldset>
              <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Your signatures</legend>
              <ul className="mt-2 grid grid-cols-2 gap-2">
                {signatures.map((signature, index) => (
                  <li key={signature.id} className="relative">
                    <SignatureChoice signature={signature} label={`Signature ${index + 1}`} selected={signature.id === selected} onSelect={() => setSelected(signature.id)} />
                    <button type="button" aria-label={`Delete signature ${index + 1}`} onClick={() => { setSignatures((list) => list.filter((item) => item.id !== signature.id)); changePlacements((list) => list.filter((item) => item.signatureId !== signature.id)); if (selected === signature.id) setSelected(null) }}
                      className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-destructive"><X className="size-3" aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs" role="status">{placements.length ? `${placements.length} signature${placements.length === 1 ? "" : "s"} on ${pagesSigned} page${pagesSigned === 1 ? "" : "s"}` : "No signatures placed yet."}</p>
            <button type="button" onClick={() => void sign()} disabled={!source || !placements.length || Boolean(busy)} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
              {busy === "signing" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Sign & download
            </button>
            {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
            {result && !error && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5 text-[11px]" role="status">
                <span className="flex items-center gap-2 text-muted-foreground"><Check className="size-3.5 text-primary" aria-hidden="true" /> Signed · {result.fileName}</span>
                <button type="button" onClick={() => downloadPdfArtifact(result.blob, result.fileName)} className="font-semibold text-primary hover:underline">Again</button>
              </div>
            )}
          </div>
          <div className="flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            The signature becomes part of the page, like ink on paper. It is an electronic signature, not a certificate-based digital signature. Your signatures are kept only in this browser.
          </div>
        </aside>
      </div>
    </div>
  )
}

function SignatureChoice({ signature, label, selected, onSelect }: { signature: Signature; label: string; selected: boolean; onSelect: () => void }) {
  const url = useObjectUrl(signature.png)
  return (
    <button type="button" aria-pressed={selected} aria-label={label} onClick={onSelect} className={`flex h-16 w-full items-center justify-center rounded-xl border bg-white p-2 ${selected ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/40"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
      {url && <img src={url} alt="" className="max-h-full max-w-full object-contain" />}
    </button>
  )
}

/** Type, draw or upload a signature. */
function SignatureMaker({ onCreate }: { onCreate: (picture: SignaturePicture) => void }) {
  const [mode, setMode] = React.useState<"type" | "draw" | "upload">("type")
  const [name, setName] = React.useState("")
  const [font, setFont] = React.useState<SignatureFont>(SIGNATURE_FONTS[0].family)
  const [colour, setColour] = React.useState<string>(INK_COLOURS[0].value)
  const [removePaper, setRemovePaper] = React.useState(true)
  const [working, setWorking] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const pad = React.useRef<DrawPadHandle>(null)
  const upload = React.useRef<HTMLInputElement>(null)

  async function create(make: () => Promise<SignaturePicture | null>, empty: string) {
    setWorking(true)
    setProblem(null)
    try {
      const picture = await make()
      if (picture) onCreate(picture)
      else setProblem(empty)
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "That signature couldn’t be made.")
    } finally {
      setWorking(false)
    }
  }

  const tabs = [{ value: "type", label: "Type", icon: Type }, { value: "draw", label: "Draw", icon: PenLine }, { value: "upload", label: "Upload", icon: Upload }] as const
  return (
    <div className="space-y-3">
      <p className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Create a signature</p>
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-background/30 p-1" role="tablist">
        {tabs.map((tab) => (
          <button key={tab.value} type="button" role="tab" aria-selected={mode === tab.value} onClick={() => setMode(tab.value)} className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium ${mode === tab.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            <tab.icon className="size-3.5" aria-hidden="true" /> {tab.label}
          </button>
        ))}
      </div>
      {mode !== "upload" && (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          Ink
          {INK_COLOURS.map((ink) => (
            <button key={ink.value} type="button" aria-label={`${ink.label} ink`} aria-pressed={colour === ink.value} onClick={() => setColour(ink.value)} className={`size-6 rounded-full border-2 ${colour === ink.value ? "border-primary" : "border-transparent"}`}>
              <span className="block size-full rounded-full" style={{ background: ink.value }} />
            </button>
          ))}
        </div>
      )}
      {mode === "type" && (
        <>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" aria-label="Your name" maxLength={60} className="h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-sm outline-none focus:border-primary" />
          <div className="grid gap-1.5">
            {SIGNATURE_FONTS.map((option) => (
              <button key={option.family} type="button" aria-pressed={font === option.family} aria-label={`${option.label} style`} onClick={() => setFont(option.family)}
                className={`h-12 truncate rounded-xl border bg-white px-3 text-left text-2xl ${font === option.family ? "border-primary ring-2 ring-primary/30" : "border-border"}`} style={{ fontFamily: `"${option.family}", cursive`, color: colour }}>
                {name.trim() || "Your name"}
              </button>
            ))}
          </div>
          <button type="button" disabled={!name.trim() || working} onClick={() => void create(() => typedSignature(name.trim(), font, colour), "Type your name first.")} className="h-9 w-full rounded-xl border border-border text-xs font-semibold hover:bg-accent disabled:opacity-35">Use this signature</button>
        </>
      )}
      {mode === "draw" && (
        <>
          <DrawPad ref={pad} colour={colour} />
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={() => pad.current?.clear()} className="flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-xs hover:bg-accent"><Eraser className="size-3.5" aria-hidden="true" /> Clear</button>
            <button type="button" disabled={working} onClick={() => void create(async () => pad.current ? trimmedPng(pad.current.canvas()) : null, "Draw your signature in the box first.")} className="h-9 rounded-xl border border-border text-xs font-semibold hover:bg-accent disabled:opacity-35">Use this signature</button>
          </div>
        </>
      )}
      {mode === "upload" && (
        <>
          <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a picture of your signature" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void create(() => uploadedSignature(file, removePaper), "That picture looks empty.") }} />
          <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={removePaper} onChange={(event) => setRemovePaper(event.target.checked)} className="size-4" /> Remove the white paper behind it</label>
          <button type="button" disabled={working} onClick={() => upload.current?.click()} className="flex h-16 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40">
            <Upload className="size-4" aria-hidden="true" /> Choose a photo or scan
          </button>
        </>
      )}
      {working && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> Preparing…</p>}
      {problem && <p className="text-[11px] text-destructive" role="alert">{problem}</p>}
    </div>
  )
}

type DrawPadHandle = { canvas: () => HTMLCanvasElement; clear: () => void }

/** A drawing pad that follows a mouse, pen or finger with smoothed strokes. */
const DrawPad = React.forwardRef<DrawPadHandle, { colour: string }>(function DrawPad({ colour }, ref) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const last = React.useRef<{ x: number; y: number; mid: { x: number; y: number } } | null>(null)
  React.useImperativeHandle(ref, () => ({
    canvas: () => canvas.current!,
    clear: () => { const element = canvas.current; element?.getContext("2d")?.clearRect(0, 0, element.width, element.height) },
  }))

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: ((event.clientX - rect.left) / rect.width) * event.currentTarget.width, y: ((event.clientY - rect.top) / rect.height) * event.currentTarget.height }
  }
  return (
    <canvas
      ref={canvas}
      width={900}
      height={300}
      aria-label="Draw your signature"
      className="h-[110px] w-full touch-none rounded-xl border border-border bg-white"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const at = point(event)
        last.current = { ...at, mid: at }
        const context = event.currentTarget.getContext("2d")!
        context.fillStyle = colour
        context.beginPath()
        context.arc(at.x, at.y, 3, 0, Math.PI * 2)
        context.fill()
      }}
      onPointerMove={(event) => {
        if (!last.current) return
        const at = point(event)
        const mid = { x: (last.current.x + at.x) / 2, y: (last.current.y + at.y) / 2 }
        const context = event.currentTarget.getContext("2d")!
        context.strokeStyle = colour
        context.lineWidth = 6
        context.lineCap = "round"
        context.lineJoin = "round"
        context.beginPath()
        context.moveTo(last.current.mid.x, last.current.mid.y)
        context.quadraticCurveTo(last.current.x, last.current.y, mid.x, mid.y)
        context.stroke()
        last.current = { ...at, mid }
      }}
      onPointerUp={() => { last.current = null }}
      onPointerCancel={() => { last.current = null }}
    />
  )
})

/** The current page with its signatures, which can be moved, resized, copied and removed. */
function PageCanvas({ preview, page, placements, signatures, active, canPlace, onPlace, onSelect, onMove, onRemove, onCopy }: {
  preview: PreviewDocument | null
  page: number
  placements: Placement[]
  signatures: Signature[]
  active: string | null
  canPlace: boolean
  onPlace: (x: number, y: number, aspect: number) => void
  onSelect: (id: string | null) => void
  onMove: (id: string, box: Placement["box"]) => void
  onRemove: (id: string) => void
  onCopy: (id: string) => void
}) {
  const holder = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [size, setSize] = React.useState<{ page: number; width: number; height: number } | null>(null)
  const drag = React.useRef<{ id: string; mode: "move" | "resize"; startX: number; startY: number; box: Placement["box"] } | null>(null)

  React.useEffect(() => {
    if (!preview || !canvas.current || !holder.current) return
    const abort = new AbortController()
    // The whole page fits in the window, so a signature can go at the bottom without scrolling.
    const width = Math.min(760, holder.current.clientWidth)
    const height = Math.max(420, window.innerHeight - 340)
    preview.renderPage({ canvas: canvas.current, pageNumber: page + 1, width, maximumHeight: height, pixelRatio: Math.min(2, window.devicePixelRatio || 1), signal: abort.signal })
      .then(() => { const element = canvas.current; if (element) setSize({ page, width: parseFloat(element.style.width), height: parseFloat(element.style.height) }) })
      .catch(() => undefined)
    return () => abort.abort()
  }, [preview, page])

  const shown = size && size.page === page ? size : null
  const fraction = (event: React.PointerEvent) => {
    const rect = canvas.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
  }

  return (
    <div ref={holder} className="mt-3 flex justify-center">
      <div className="relative shadow-md" data-page-ready={shown ? "true" : "false"} style={shown ? { width: shown.width, height: shown.height } : { minHeight: 360, width: "100%" }}>
        <canvas ref={canvas} aria-label={`Page ${page + 1}`} className={`block bg-white ${canPlace ? "cursor-crosshair" : ""}`}
          onPointerDown={(event) => {
            if (!shown) return
            onSelect(null)
            if (!canPlace) return
            const at = fraction(event)
            onPlace(at.x, at.y, shown.width / shown.height)
          }} />
        {!shown && <span className="absolute inset-0 flex items-center justify-center"><LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-hidden="true" /></span>}
        {shown && placements.map((placement) => {
          const signature = signatures.find((item) => item.id === placement.signatureId)
          const [left, top, width, height] = placement.box
          const isActive = active === placement.id
          return (
            <div key={placement.id} data-placement={placement.id} role="group" aria-label="Placed signature"
              className={`absolute touch-none ${isActive ? "outline-2 outline-primary outline-dashed" : "hover:outline hover:outline-1 hover:outline-primary/50"}`}
              style={{ left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%`, cursor: "move" }}
              onPointerDown={(event) => {
                event.stopPropagation()
                event.currentTarget.setPointerCapture(event.pointerId)
                const at = fraction(event)
                drag.current = { id: placement.id, mode: (event.target as HTMLElement).dataset.handle ? "resize" : "move", startX: at.x, startY: at.y, box: placement.box }
                onSelect(placement.id)
              }}
              onPointerMove={(event) => {
                const state = drag.current
                if (!state || state.id !== placement.id) return
                const at = fraction(event)
                const [x, y, w, h] = state.box
                if (state.mode === "move") {
                  onMove(placement.id, [clamp(x + at.x - state.startX, 0, 1 - w), clamp(y + at.y - state.startY, 0, 1 - h), w, h])
                } else {
                  // Resizing keeps the signature's proportions.
                  const nextWidth = clamp(w + at.x - state.startX, 0.04, 1 - x)
                  const nextHeight = (nextWidth / w) * h
                  if (y + nextHeight <= 1) onMove(placement.id, [x, y, nextWidth, nextHeight])
                }
              }}
              onPointerUp={() => { drag.current = null }}
            >
              <SignatureImage signature={signature} />
              {isActive && (
                <>
                  <span data-handle="resize" aria-hidden="true" className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-primary" />
                  <span className="absolute -top-8 right-0 flex gap-1">
                    <button type="button" aria-label="Copy to every page" title="Copy to every page" onPointerDown={(event) => event.stopPropagation()} onClick={() => onCopy(placement.id)} className="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm hover:text-foreground"><Copy className="size-3.5" aria-hidden="true" /></button>
                    <button type="button" aria-label="Remove this signature" title="Remove" onPointerDown={(event) => event.stopPropagation()} onClick={() => onRemove(placement.id)} className="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm hover:text-destructive"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                  </span>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SignatureImage({ signature }: { signature: Signature | undefined }) {
  const url = useObjectUrl(signature?.png)
  // eslint-disable-next-line @next/next/no-img-element -- local object URL
  return url ? <img src={url} alt="" draggable={false} className="pointer-events-none size-full select-none" /> : null
}

"use client"

import "@fontsource/dancing-script/latin-400.css"
import "@fontsource/caveat/latin-400.css"

import "drawesome/styles.css"

import * as React from "react"
import { DrawSurface, PEN_BY_ID, toPng, toSvg, useDrawing, type DrawingController, type PenId } from "drawesome"
import { Check, ChevronLeft, ChevronRight, Copy, Download, Eraser, FileText, LoaderCircle, PenLine, ShieldCheck, Trash2, Type, Undo2, Upload, X } from "lucide-react"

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
import { ActionButton } from "@/components/ui/action-button"
import { DropZone } from "@/components/workspace/tool-kit"
import { ToolPage } from "@/components/workspace/page-layout"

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
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl p-4" aria-label="Your PDF">
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF to sign" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-[13px]/[18px] font-medium">{source.file.name}</span>
                <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
                <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setPlacements([]); setResult(null) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </div>
              <div className="mt-3 flex items-center justify-center gap-3 text-[12px]/[16px]">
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
            <DropZone title="Drop the PDF to sign here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={() => inputRef.current?.click()} onFiles={(list) => void addFile(list)} />
          )}
        </section>

        <aside className="order-first h-fit space-y-4 rounded-3xl lg:order-none border border-border bg-card/70 p-4 shadow-sm lg:sticky lg:top-4">
          <SignatureMaker onCreate={addSignature} />

          {signatures.length > 0 && (
            <fieldset>
              <legend className="text-[12px] font-medium text-foreground/80">Your signatures</legend>
              <ul className="mt-2 grid grid-cols-2 gap-2">
                {signatures.map((signature, index) => (
                  <li key={signature.id} className="relative">
                    <SignatureChoice signature={signature} label={`Signature ${index + 1}`} selected={signature.id === selected} onSelect={() => setSelected(signature.id)} />
                    <button type="button" aria-label={`Delete signature ${index + 1}`} onClick={() => { setSignatures((list) => list.filter((item) => item.id !== signature.id)); changePlacements((list) => list.filter((item) => item.signatureId !== signature.id)); if (selected === signature.id) setSelected(null) }}
                      className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:text-destructive"><X className="size-3" aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-[12px]/[16px]" role="status">{placements.length ? `${placements.length} signature${placements.length === 1 ? "" : "s"} on ${pagesSigned} page${pagesSigned === 1 ? "" : "s"}` : "No signatures placed yet."}</p>
            <ActionButton onClick={() => void sign()} disabled={!source || !placements.length || Boolean(busy)} className="w-full">
              {busy === "signing" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Sign & download
            </ActionButton>
            {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
            {result && !error && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5 text-[11px]" role="status">
                <span className="flex items-center gap-2 text-muted-foreground"><Check className="size-3.5 text-primary" aria-hidden="true" /> Signed · {result.fileName}</span>
                <button type="button" onClick={() => downloadPdfArtifact(result.blob, result.fileName)} className="font-semibold text-primary hover:underline">Again</button>
              </div>
            )}
          </div>
          <div className="flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            The signature becomes part of the page, like ink on paper. It is an electronic signature, not a certificate-based digital signature. Your signatures are kept only in this browser.
          </div>
        </aside>
      </div>
    </ToolPage>
  )
}

function SignatureChoice({ signature, label, selected, onSelect }: { signature: Signature; label: string; selected: boolean; onSelect: () => void }) {
  const url = useObjectUrl(signature.png)
  return (
    <button type="button" aria-pressed={selected} aria-label={label} onClick={onSelect} className={`flex h-16 w-full items-center justify-center rounded-xl border bg-white dark:bg-neutral-300/85 p-2 ${selected ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/40"}`}>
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
  const drawing = useDrawing()
  const [pen, setPen] = React.useState<PenId>("pen")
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
      <p className="text-[12px] font-medium text-foreground/80">Create a signature</p>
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
            <button key={ink.value} type="button" aria-label={`${ink.label} ink`} aria-pressed={colour === ink.value} onClick={() => setColour(ink.value)} className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 ${colour === ink.value ? "border-primary" : "border-transparent hover:border-border"}`}>
              <span className="block size-5 rounded-full ring-1 ring-border" style={{ background: ink.value }} />
            </button>
          ))}
        </div>
      )}
      {mode === "type" && (
        <>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" aria-label="Your name" maxLength={60} className="h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-[13px]/[18px] outline-none focus:border-primary" />
          <div className="grid gap-1.5">
            {SIGNATURE_FONTS.map((option) => (
              <button key={option.family} type="button" aria-pressed={font === option.family} aria-label={`${option.label} style`} onClick={() => setFont(option.family)}
                className={`h-12 truncate rounded-xl border bg-white dark:bg-neutral-300/85 px-3 text-left text-2xl ${font === option.family ? "border-primary ring-2 ring-primary/30" : "border-border"}`} style={{ fontFamily: `"${option.family}", cursive`, color: colour }}>
                {name.trim() || "Your name"}
              </button>
            ))}
          </div>
          <button type="button" disabled={!name.trim() || working} onClick={() => void create(() => typedSignature(name.trim(), font, colour), "Type your name first.")} className="h-9 w-full rounded-xl border border-border text-[12px]/[16px] font-semibold hover:bg-accent disabled:opacity-35">Use this signature</button>
        </>
      )}
      {mode === "draw" && (
        <>
          <PenPicker pen={pen} onChange={setPen} />
          <DrawPad drawing={drawing} pen={pen} colour={colour} />
          <div className="grid grid-cols-[auto_auto_1fr] gap-2">
            <ActionButton tone="secondary" size="md" aria-label="Undo" disabled={!drawing.canUndo} onClick={drawing.undo}><Undo2 className="size-3.5" aria-hidden="true" /></ActionButton>
            <ActionButton tone="secondary" size="md" disabled={!drawing.strokes.length} onClick={drawing.clear}><Eraser className="size-3.5" aria-hidden="true" /> Clear</ActionButton>
            <button type="button" disabled={working} onClick={() => void create(() => drawnSignature(drawing), "Draw your signature in the box first.")} className="h-9 rounded-xl border border-border text-[12px]/[16px] font-semibold hover:bg-accent disabled:opacity-35">Use this signature</button>
          </div>
        </>
      )}
      {mode === "upload" && (
        <>
          <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a picture of your signature" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void create(() => uploadedSignature(file, removePaper), "That picture looks empty.") }} />
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-[11px]"><input type="checkbox" checked={removePaper} onChange={(event) => setRemovePaper(event.target.checked)} className="size-4" /> Remove the white paper behind it</label>
          <button type="button" disabled={working} onClick={() => upload.current?.click()} className="flex h-16 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-[12px]/[16px] text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40">
            <Upload className="size-4" aria-hidden="true" /> Choose a photo or scan
          </button>
        </>
      )}
      {working && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> Preparing…</p>}
      {problem && <p className="text-[11px] text-destructive" role="alert">{problem}</p>}
    </div>
  )
}

/** The drawing surface, in board units. 5:2 leaves room for a long name and a tall flourish. */
const BOARD = { w: 450, h: 180 }
/** The pens a signature is likely to be written with, from Drawesome's set. */
const SIGNATURE_PENS: { id: PenId; label: string }[] = [
  { id: "pen", label: "Pen" },
  { id: "fountain", label: "Fountain" },
  { id: "fineliner", label: "Fineliner" },
]

/** A short wave in each pen, sped up in the middle the way a hand moves, so the buttons show how each one writes. */
const sampleStroke = (pen: PenId): string => {
  const points: [number, number, number][] = []
  for (let step = 0; step <= 40; step++) {
    const t = step / 40
    const eased = t - Math.sin(t * Math.PI * 2) / (Math.PI * 2) * 0.6
    points.push([6 + eased * 84, 13 - Math.sin(eased * Math.PI * 3) * 6, 0.5])
  }
  const svg = toSvg([{ id: 1, pen, color: "#000", size: PEN_BY_ID[pen].defaultSize * 0.55, opacity: 1, points }], 96, 26, null)
  // Drawn in the button's text colour, so it reads in both themes.
  return svg.replace(/fill="#000"/g, 'fill="currentColor"').replace(/stroke="#000"/g, 'stroke="currentColor"')
}

function PenPicker({ pen, onChange }: { pen: PenId; onChange: (pen: PenId) => void }) {
  const samples = React.useMemo(() => new Map(SIGNATURE_PENS.map((option) => [option.id, sampleStroke(option.id)])), [])
  return (
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Pen">
      {SIGNATURE_PENS.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={pen === option.id} onClick={() => onChange(option.id)}
          className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10.5px] font-medium transition-colors ${pen === option.id ? "border-primary/60 bg-accent text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>
          <span className="block h-[18px] w-[66px] [&>svg]:h-full [&>svg]:w-full" aria-hidden="true" dangerouslySetInnerHTML={{ __html: samples.get(option.id)! }} />
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A signature pad: Drawesome's pens, which thin and swell with speed (or real pen pressure) like ink. */
function DrawPad({ drawing, pen, colour }: { drawing: DrawingController; pen: PenId; colour: string }) {
  const tool = React.useMemo(() => ({ kind: "pen" as const, pen, color: colour, size: PEN_BY_ID[pen].defaultSize, opacity: 1 }), [pen, colour])
  return (
    <div role="group" aria-label="Draw your signature" className="relative aspect-[5/2] w-full touch-none overflow-hidden rounded-xl border border-border bg-white dark:bg-neutral-300/85">
      <span className="pointer-events-none absolute inset-x-6 bottom-[26%] border-b border-dashed border-neutral-300 dark:border-neutral-500" aria-hidden="true" />
      <DrawSurface drawing={drawing} board={BOARD} background="transparent" tool={tool} className="relative" />
    </div>
  )
}

/** The drawing as a picture cropped to its ink, at three times the board's size so it stays sharp when printed. */
async function drawnSignature(drawing: DrawingController): Promise<SignaturePicture | null> {
  if (!drawing.strokes.length) return null
  const png = await toPng(drawing.strokes, BOARD.w, BOARD.h, null, 3)
  const bitmap = await createImageBitmap(png)
  const canvas = document.createElement("canvas")
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return trimmedPng(canvas)
}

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

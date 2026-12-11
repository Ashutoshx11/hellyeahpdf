/**
 * Runs a workflow: nodes execute in dependency order, each through the same engine its tool page uses
 * (handed in as `Executors`, so tests can run the real worker code in Node). A failure stops only the nodes
 * that depend on it; cancelling stops the node that's running and skips the rest.
 *
 * The run order and the batch rule (a node given several PDFs applies to each) follow BentoPDF's workflow
 * engine (© BentoPDF contributors, AGPL-3.0; src/js/workflow/engine.ts).
 */


import {
  DocumentJobError,
  documentError,
  type DocumentArtifact,
  type DocumentError,
  type OcrPage,
  type PdfJobRequest,
  type PdfJobResult,
  type PdfMetadata,
  type PdfOperationOptions,
} from "../../../lib/document-runtime/contracts.ts"
import type { BlankSensitivity } from "../../../lib/document-runtime/analysis/blank-pages.ts"
import { plural } from "../../../lib/text/count.ts"
import { NODE_CATALOG } from "../../../lib/workflow/catalog.ts"
import { outputName, type OutputFormat } from "../../image-tools/model/formats.ts"
import { suffixFor, type ImageJob, type JobResult, type ToolKind } from "../../image-tools/model/jobs.ts"
import { blockingProblems, graphProblems, pipeline, sourcesOf, type InputFiles, type WorkflowGraph, type WorkflowNode } from "./graph.ts"
import { NODE_SPECS, nodeName } from "./nodes.ts"

export type NodeStatus = "waiting" | "running" | "completed" | "failed" | "skipped" | "cancelled"
export type NodeUpdate = { nodeId: string; status: NodeStatus; detail?: string; error?: DocumentError; progress?: number }
export type WorkflowOutput = { nodeId: string; fileName: string; zip: boolean; files: File[] }

/** The engines a run uses. In the browser they are the tool pages' workers; in tests, the same code in Node. */
export type Executors = {
  pdf: (request: PdfJobRequest, onProgress: (fraction: number) => void) => Promise<PdfJobResult>
  image: (file: File, job: ImageJob) => Promise<JobResult>
  /** Zero-based indexes of the blank pages, and how many pages there are. */
  blankPages: (file: File, sensitivity: BlankSensitivity, signal: AbortSignal, onProgress: (fraction: number) => void) => Promise<{ blank: number[]; pageCount: number }>
  recognize: (file: File, options: { languages: Array<"eng" | "hin">; dpi: number; skipPagesWithText: boolean; signal: AbortSignal; onProgress: (fraction: number) => void }) => Promise<OcrPage[]>
  renderPages: (file: File, options: { format: "png" | "jpeg"; dpi: number; signal: AbortSignal; onProgress: (fraction: number) => void }) => Promise<Array<{ blob: Blob; pageNumber: number }>>
  readText: (file: File, signal: AbortSignal) => Promise<string>
}

const mimeByExtension: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", gif: "image/gif",
  bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", txt: "text/plain", zip: "application/zip",
}
const extensionOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ""
export const stemOf = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "file"

async function unzip(blob: Blob) {
  const { default: JSZip } = await import("jszip")
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  const entries = Object.values(zip.files).filter((entry) => !entry.dir)
  return Promise.all(entries.map(async (entry) => {
    const name = entry.name.split("/").pop() || entry.name
    return new File([new Uint8Array(await entry.async("uint8array"))], name, { type: mimeByExtension[extensionOf(name)] ?? "application/octet-stream" })
  }))
}

function artifactOf(result: PdfJobResult): DocumentArtifact {
  if (!("artifact" in result)) throw new DocumentJobError("INVALID_OUTPUT", "A step returned an unexpected result. Please retry.")
  return result.artifact
}

/** Names for files in one ZIP: repeats get " (2)", " (3)"…, compared without regard to case. */
export function uniqueNames(names: string[]) {
  const taken = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf(".")
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ""
    let candidate = name
    for (let count = 2; taken.has(candidate.toLowerCase()); count++) candidate = `${stem} (${count})${extension}`
    taken.add(candidate.toLowerCase())
    return candidate
  })
}

/** "1-3, 5" for zero-based [0, 1, 2, 4]. */
export function pageList(indexes: number[]) {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b)
  const runs: string[] = []
  for (let index = 0; index < sorted.length; index += 1) {
    let end = index
    while (sorted[end + 1] === sorted[end] + 1) end += 1
    runs.push(end > index ? `${sorted[index] + 1}-${sorted[end] + 1}` : `${sorted[index] + 1}`)
    index = end
  }
  return runs.join(", ")
}

const describe = (files: File[]) => plural(files.length, "file")

const imageTool: Record<ImageJob["kind"], ToolKind> = { compress: "compress", convert: "convert", resize: "resize", crop: "crop", strip: "strip", rotate: "rotate", watermark: "watermark", adjust: "adjust" }
const isOutputFormat = (format: string): format is OutputFormat => format === "jpeg" || format === "png" || format === "webp" || format === "avif"

/** The file a download node saves: one file as it is, several (or a ZIP node) packed into a ZIP. */
export async function packOutput(output: WorkflowOutput): Promise<{ blob: Blob; fileName: string }> {
  const base = output.fileName.trim() || "output"
  if (!output.zip && output.files.length === 1) {
    const only = output.files[0]
    const extension = extensionOf(only.name)
    return { blob: only, fileName: extension ? `${base}.${extension}` : base }
  }
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  const names = uniqueNames(output.files.map((file) => file.name))
  // PDFs, images and ZIPs are already compressed; storing them is as small and much faster.
  output.files.forEach((file, index) => zip.file(names[index], file, { binary: true }))
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE", mimeType: "application/zip" })
  return { blob, fileName: `${base}.zip` }
}

type Context = {
  executors: Executors
  signal: AbortSignal
  runId: string
  revision: number
  progress: (fraction: number) => void
}

async function pdfJob(context: Context, operation: PdfOperationOptions, files: File[], onProgress = context.progress) {
  context.revision += 1
  const request = {
    version: 1, jobId: crypto.randomUUID(), sessionId: context.runId, revision: context.revision, ...operation,
    sources: files.map((file) => ({ id: crypto.randomUUID(), file })),
  } as PdfJobRequest
  return context.executors.pdf(request, onProgress)
}

async function filesOf(artifact: DocumentArtifact) {
  if (artifact.blob.type === "application/zip") return unzip(artifact.blob)
  return [new File([artifact.blob], artifact.fileName, { type: artifact.blob.type || "application/pdf" })]
}

/** Runs `each` on every file, reporting overall progress. */
async function eachFile(context: Context, files: File[], each: (file: File, progress: (fraction: number) => void) => Promise<File[]>) {
  const produced: File[] = []
  for (const [index, file] of files.entries()) {
    if (context.signal.aborted) throw new DocumentJobError("CANCELLED", "Cancelled.")
    produced.push(...await each(file, (fraction) => context.progress((index + Math.min(1, Math.max(0, fraction))) / files.length)))
    context.progress((index + 1) / files.length)
  }
  return produced
}

async function runNode(node: WorkflowNode, inputs: Record<string, File[]>, context: Context): Promise<File[]> {
  const run = NODE_SPECS[node.kind].run
  const all = Object.values(inputs).flat()
  const options = node.options
  switch (run.kind) {
    case "input":
    case "download":
      return all
    case "pdf": {
      const operation = run.operation(options)
      if (run.mode === "combine") {
        if (node.kind === "merge" && all.length === 1) return all
        return filesOf(artifactOf(await pdfJob(context, operation, all)))
      }
      if (run.mode === "pair") {
        const [firstSocket, secondSocket] = NODE_CATALOG[node.kind].inputs
        const first = inputs[firstSocket.id] ?? []
        const second = inputs[secondSocket.id] ?? []
        if (!second.length) throw new DocumentJobError("INVALID_REQUEST", `${nodeName(node.kind)} needs a PDF on ${secondSocket.label}.`)
        return eachFile(context, first, async (file, progress) => filesOf(artifactOf(await pdfJob(context, operation, [file, second[first.indexOf(file)] ?? second[0]], progress))))
      }
      return eachFile(context, all, async (file, progress) => filesOf(artifactOf(await pdfJob(context, operation, [file], progress))))
    }
    case "images-to-pdf":
      return filesOf(artifactOf(await pdfJob(context, run.operation(options), all)))
    case "image": {
      const job = run.job(options)
      return eachFile(context, all, async (file) => {
        const { blob, ...result } = await context.executors.image(file, job)
        const name = result.keptOriginal || !isOutputFormat(result.format) ? file.name : outputName(file.name, suffixFor(imageTool[job.kind], result.input, result.format), result.format)
        return [new File([blob], name, { type: blob.type })]
      })
    }
    case "remove-blank-pages":
      return eachFile(context, all, async (file, progress) => {
        const { blank, pageCount } = await context.executors.blankPages(file, options.sensitivity as BlankSensitivity, context.signal, (fraction) => progress(fraction * 0.8))
        if (!blank.length) return [file]
        if (blank.length >= pageCount) throw new DocumentJobError("INVALID_REQUEST", `Every page of “${file.name}” looks blank, so nothing would be left. Try a stricter sensitivity.`)
        const artifact = artifactOf(await pdfJob(context, { operation: "pdf.delete-pages", pages: pageList(blank) }, [file]))
        return [new File([artifact.blob], file.name.replace(/\.pdf$/i, "") + "-no-blanks.pdf", { type: "application/pdf" })]
      })
    case "ocr":
      return eachFile(context, all, async (file, progress) => {
        const languages = String(options.language).split("+") as Array<"eng" | "hin">
        const pages = await context.executors.recognize(file, { languages, dpi: Number(options.dpi), skipPagesWithText: Boolean(options.skipText), signal: context.signal, onProgress: (fraction) => progress(fraction * 0.9) })
        // Every page already had text: the PDF is already searchable.
        if (!pages.length) return [file]
        return filesOf(artifactOf(await pdfJob(context, { operation: "pdf.add-text-layer", pages }, [file])))
      })
    case "pdf-to-images":
      return eachFile(context, all, async (file, progress) => {
        const format = options.format === "jpeg" ? "jpeg" : "png"
        const pages = await context.executors.renderPages(file, { format, dpi: Number(options.dpi), signal: context.signal, onProgress: progress })
        return pages.map((page) => new File([page.blob], `${stemOf(file.name)}-page-${page.pageNumber}.${format === "png" ? "png" : "jpg"}`, { type: page.blob.type }))
      })
    case "pdf-to-text":
      return eachFile(context, all, async (file) => [new File([await context.executors.readText(file, context.signal)], `${stemOf(file.name)}.txt`, { type: "text/plain" })])
    case "edit-metadata":
      return eachFile(context, all, async (file) => {
        const current = await pdfJob(context, { operation: "pdf.read-metadata" }, [file])
        if (!("metadata" in current)) throw new DocumentJobError("INVALID_OUTPUT", "The document details couldn’t be read.")
        const metadata: PdfMetadata = { ...current.metadata }
        for (const key of ["title", "author", "subject", "keywords"] as const) if (String(options[key] ?? "").trim()) metadata[key] = String(options[key]).trim()
        return filesOf(artifactOf(await pdfJob(context, { operation: "pdf.set-metadata", metadata, clear: false }, [file])))
      })
  }
}

/** Throws when the graph can't run; the first problem is the message. */
export function assertRunnable(graph: WorkflowGraph, inputs: InputFiles) {
  const problems = blockingProblems(graphProblems(graph, inputs))
  if (problems.length) throw new DocumentJobError("INVALID_REQUEST", problems[0].message)
}

/** Runs the graph. Outputs come back top to bottom as they sit on the canvas. */
export async function runWorkflow(graph: WorkflowGraph, inputs: InputFiles, executors: Executors, onUpdate: (update: NodeUpdate) => void, signal: AbortSignal = new AbortController().signal): Promise<WorkflowOutput[]> {
  assertRunnable(graph, inputs)
  const { order } = pipeline(graph)
  const results = new Map<string, File[] | null>()
  const outputs: WorkflowOutput[] = []
  const context: Context = { executors, signal, runId: crypto.randomUUID(), revision: 0, progress: () => {} }
  order.forEach((node) => onUpdate({ nodeId: node.id, status: "waiting" }))

  for (const node of order) {
    if (signal.aborted) { results.set(node.id, null); onUpdate({ nodeId: node.id, status: "cancelled" }); continue }
    const handles = NODE_CATALOG[node.kind].inputs
    const upstream = handles.map((socket) => [socket.id, sourcesOf(graph, node.id, socket.id).map((source) => results.get(source.id))] as const)
    if (upstream.some(([, list]) => list.some((files) => !files))) { results.set(node.id, null); onUpdate({ nodeId: node.id, status: "skipped" }); continue }
    const incoming = Object.fromEntries(upstream.map(([id, list]) => [id, (list as File[][]).flat()]))

    onUpdate({ nodeId: node.id, status: "running", progress: 0 })
    context.progress = (fraction) => onUpdate({ nodeId: node.id, status: "running", progress: Math.min(1, Math.max(0, fraction)) })
    try {
      const produced = handles.length ? await runNode(node, incoming, context) : (inputs[node.id] ?? [])
      if (signal.aborted) throw new DocumentJobError("CANCELLED", "Cancelled.")
      if (!produced.length) throw new DocumentJobError("INVALID_OUTPUT", `${nodeName(node.kind)} produced no files.`)
      results.set(node.id, produced)
      const run = NODE_SPECS[node.kind].run
      if (run.kind === "download") outputs.push({ nodeId: node.id, fileName: String(node.options.fileName ?? "").trim() || "output", zip: run.zip, files: produced })
      onUpdate({ nodeId: node.id, status: "completed", detail: describe(produced), progress: 1 })
    } catch (error) {
      results.set(node.id, null)
      const failure = signal.aborted || (error instanceof DOMException && error.name === "AbortError") ? { code: "CANCELLED" as const, message: "Cancelled." } : documentError(error)
      if (failure.code === "WORKER_FAILED" && error instanceof Error && !(error instanceof DocumentJobError)) failure.message = error.message || failure.message
      onUpdate({ nodeId: node.id, status: failure.code === "CANCELLED" ? "cancelled" : "failed", error: failure })
    }
  }
  const position = new Map(graph.nodes.map((node) => [node.id, node.position]))
  return outputs.sort((first, second) => position.get(first.nodeId)!.y - position.get(second.nodeId)!.y || position.get(first.nodeId)!.x - position.get(second.nodeId)!.x)
}

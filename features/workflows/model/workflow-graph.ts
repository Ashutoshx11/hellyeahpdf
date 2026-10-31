import JSZip from "jszip"

import {
  DocumentJobError,
  documentError,
  isRecord,
  validatePdfJobRequest,
  type DocumentArtifact,
  type DocumentError,
  type PdfJobRequest,
  type PdfJobResult,
  type PdfOperationOptions,
} from "../../../lib/document-runtime/contracts.ts"
import type { PdfRecipe } from "./pdf-recipe.ts"

export type NodeKind =
  | "input-pdf" | "input-images"
  | "merge" | "rotate" | "organize" | "flip" | "crop" | "pages-per-sheet" | "split"
  | "delete-pages" | "reverse" | "booklet" | "blank-pages" | "split-halves"
  | "watermark" | "page-numbers" | "flatten" | "remove-annotations" | "grayscale" | "invert"
  | "compress" | "repair" | "protect" | "remove-metadata"
  | "output"
export type NodeCategory = "Input" | "Organize" | "Edit" | "Optimize" | "Secure" | "Output"
export type NodeOptions = Record<string, unknown>

type NodeSpec = {
  label: string
  description: string
  category: NodeCategory
  /** Accepts connections from earlier nodes. */
  accepts: boolean
  /** Can be connected to later nodes. */
  emits: boolean
  defaults: NodeOptions
  /** The worker operation this node runs, once per incoming PDF unless `combines`. */
  operation?: (options: NodeOptions) => PdfOperationOptions
  combines?: true
}

const op = <T extends PdfOperationOptions>(build: (options: NodeOptions) => T) => build

export const NODE_SPECS: Record<NodeKind, NodeSpec> = {
  "input-pdf": { label: "PDF input", description: "PDFs you choose each time the workflow runs.", category: "Input", accepts: false, emits: true, defaults: {} },
  "input-images": {
    label: "Images input", description: "Photos and scans, turned into one PDF.", category: "Input", accepts: false, emits: true,
    defaults: { pageSize: "a4", margin: "small" },
    operation: op((options) => ({ operation: "pdf.from-images", pageSize: options.pageSize, margin: options.margin }) as PdfOperationOptions),
    combines: true,
  },
  merge: { label: "Merge PDFs", description: "Combines everything connected, top to bottom.", category: "Organize", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.merge" }), combines: true },
  rotate: { label: "Rotate", description: "Turns every page clockwise.", category: "Organize", accepts: true, emits: true, defaults: { rotation: 90 }, operation: op((options) => ({ operation: "pdf.rotate", rotation: options.rotation }) as PdfOperationOptions) },
  organize: { label: "Choose pages", description: "Reorder, drop or repeat pages.", category: "Organize", accepts: true, emits: true, defaults: { order: "1" }, operation: op((options) => ({ operation: "pdf.organize", order: options.order }) as PdfOperationOptions) },
  flip: { label: "Flip / mirror", description: "Mirrors every page.", category: "Organize", accepts: true, emits: true, defaults: { direction: "horizontal" }, operation: op((options) => ({ operation: "pdf.flip", direction: options.direction }) as PdfOperationOptions) },
  crop: { label: "Crop & resize", description: "Trims margins or fits a paper size.", category: "Organize", accepts: true, emits: true, defaults: { marginMm: 0, pageSize: "a4" }, operation: op((options) => ({ operation: "pdf.crop", marginMm: options.marginMm, pageSize: options.pageSize }) as PdfOperationOptions) },
  "pages-per-sheet": {
    label: "Pages per sheet", description: "Puts 2 to 16 pages on each sheet.", category: "Organize", accepts: true, emits: true, defaults: { perSheet: 2, sheet: "a4" },
    operation: op((options) => ({ operation: "pdf.pages-per-sheet", perSheet: options.perSheet, sheet: options.sheet ?? "a4" }) as PdfOperationOptions),
  },
  booklet: {
    label: "Make a booklet", description: "Booklet order, two pages a side, to print double-sided and fold.", category: "Organize", accepts: true, emits: true, defaults: { sheet: "a4", binding: "left" },
    operation: op((options) => ({ operation: "pdf.booklet", sheet: options.sheet, binding: options.binding }) as PdfOperationOptions),
  },
  "blank-pages": {
    label: "Add blank pages", description: "Inserts blank pages at the start, the end or every few pages.", category: "Organize", accepts: true, emits: true, defaults: { where: "end", every: 2 },
    operation: op((options) => ({ operation: "pdf.insert-blank", where: options.where, pages: "", every: Math.max(1, Math.floor(Number(options.every)) || 1), count: 1 }) as PdfOperationOptions),
  },
  "split-halves": {
    label: "Split pages in half", description: "Cuts every page into two, such as scanned spreads.", category: "Organize", accepts: true, emits: true, defaults: { cut: "vertical" },
    operation: op((options) => ({ operation: "pdf.split-halves", cut: options.cut }) as PdfOperationOptions),
  },
  split: { label: "Split", description: "Separates pages into individual PDFs.", category: "Organize", accepts: true, emits: true, defaults: { mode: "every", ranges: "" }, operation: op((options) => ({ operation: "pdf.split", mode: options.mode, ranges: options.ranges }) as PdfOperationOptions) },
  "delete-pages": { label: "Delete pages", description: "Removes the pages you list.", category: "Organize", accepts: true, emits: true, defaults: { pages: "1" }, operation: op((options) => ({ operation: "pdf.delete-pages", pages: options.pages }) as PdfOperationOptions) },
  reverse: { label: "Reverse pages", description: "Puts the last page first.", category: "Organize", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.reverse" }) },
  watermark: {
    label: "Watermark", description: "Writes text such as DRAFT across every page.", category: "Edit", accepts: true, emits: true,
    defaults: { text: "CONFIDENTIAL", layout: "center", opacity: 0.2 },
    operation: op((options) => ({
      operation: "pdf.stamp-text", pages: "all", startNumber: 1,
      // No stamp for empty text, so the step reports "Enter some text" instead of doing nothing.
      stamps: String(options.text ?? "").trim() ? [{ text: String(options.text), position: options.layout === "tile" ? "tile" : "center", fontSize: 56, color: "#000000", opacity: Number(options.opacity) || 0.2, rotation: 45, font: "sans", bold: true }] : [],
    }) as PdfOperationOptions),
  },
  "page-numbers": {
    label: "Page numbers", description: "Numbers every page.", category: "Edit", accepts: true, emits: true,
    defaults: { format: "Page {n} of {total}", position: "bottom-center" },
    operation: op((options) => ({
      operation: "pdf.stamp-text", pages: "all", startNumber: 1,
      stamps: [{ text: String(options.format ?? ""), position: options.position, fontSize: 11, color: "#000000", opacity: 1, rotation: 0, font: "sans", bold: false }],
    }) as PdfOperationOptions),
  },
  grayscale: { label: "Grayscale", description: "Turns colours into shades of grey, text kept.", category: "Edit", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.recolor", mode: "grayscale" }) },
  invert: { label: "Invert colours", description: "Swaps light and dark, text kept.", category: "Edit", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.recolor", mode: "invert" }) },
  flatten: { label: "Flatten", description: "Makes filled forms and comments permanent.", category: "Edit", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.flatten" }) },
  "remove-annotations": { label: "Remove annotations", description: "Strips comments, highlights and drawings.", category: "Edit", accepts: true, emits: true, defaults: { keepLinks: true }, operation: op((options) => ({ operation: "pdf.remove-annotations", keepLinks: Boolean(options.keepLinks) }) as PdfOperationOptions) },
  compress: { label: "Compress", description: "Shrinks photos and scans.", category: "Optimize", accepts: true, emits: true, defaults: { level: "balanced" }, operation: op((options) => ({ operation: "pdf.optimize", level: options.level }) as PdfOperationOptions) },
  repair: { label: "Repair", description: "Rebuilds a damaged PDF.", category: "Optimize", accepts: true, emits: true, defaults: {}, operation: () => ({ operation: "pdf.repair" }) },
  "remove-metadata": {
    label: "Remove metadata", description: "Clears the title, author and other hidden details.", category: "Secure", accepts: true, emits: true, defaults: {},
    operation: () => ({ operation: "pdf.set-metadata", clear: true, metadata: { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" } }),
  },
  protect: {
    label: "Protect", description: "Adds a password (AES-256). Connect it straight to a Download.", category: "Secure", accepts: true, emits: true,
    defaults: { password: "", ownerPassword: "", allowPrinting: true, allowCopying: true, allowEditing: true },
    operation: op((options) => ({ operation: "pdf.protect", password: options.password, ownerPassword: options.ownerPassword, allowPrinting: options.allowPrinting, allowCopying: options.allowCopying, allowEditing: options.allowEditing }) as PdfOperationOptions),
  },
  output: { label: "Download", description: "Saves the result: one PDF, or a ZIP of several.", category: "Output", accepts: true, emits: false, defaults: { fileName: "output" } },
}

export const NODE_KINDS = Object.keys(NODE_SPECS) as NodeKind[]
const SECRET_OPTIONS = ["password", "ownerPassword"]

export type WorkflowNode = { id: string; kind: NodeKind; position: { x: number; y: number }; options: NodeOptions }
export type WorkflowEdge = { id: string; source: string; target: string }
export type WorkflowGraph = { schemaVersion: 2; id: string; name: string; nodes: WorkflowNode[]; edges: WorkflowEdge[]; savedAt: string }
export type GraphProblem = { nodeId?: string; message: string }
export type InputFiles = Record<string, File[]>

export function createNode(kind: NodeKind, position: { x: number; y: number }, id: string = crypto.randomUUID()): WorkflowNode {
  return { id, kind, position, options: structuredClone(NODE_SPECS[kind].defaults) }
}

/** The starting canvas: PDF input → Merge → Compress → Download. */
export function starterGraph(): WorkflowGraph {
  const nodes = [
    createNode("input-pdf", { x: 0, y: 80 }, "input"),
    createNode("merge", { x: 250, y: 80 }, "merge"),
    createNode("compress", { x: 500, y: 80 }, "compress"),
    createNode("output", { x: 750, y: 80 }, "output"),
  ]
  const edges = [["input", "merge"], ["merge", "compress"], ["compress", "output"]].map(([source, target]) => ({ id: `${source}-${target}`, source, target }))
  return { schemaVersion: 2, id: crypto.randomUUID(), name: "New workflow", nodes, edges, savedAt: new Date(0).toISOString() }
}

/** Whether a connection may be drawn: right direction, no duplicates, no loops. */
export function canConnect(graph: Pick<WorkflowGraph, "nodes" | "edges">, source: string, target: string) {
  const from = graph.nodes.find((node) => node.id === source)
  const to = graph.nodes.find((node) => node.id === target)
  if (!from || !to || source === target || !NODE_SPECS[from.kind].emits || !NODE_SPECS[to.kind].accepts) return false
  if (graph.edges.some((edge) => edge.source === source && edge.target === target)) return false
  // Reject if `source` is already reachable from `target`.
  const stack = [target]
  const seen = new Set<string>()
  while (stack.length) {
    const current = stack.pop()!
    if (current === source) return false
    if (seen.has(current)) continue
    seen.add(current)
    for (const edge of graph.edges) if (edge.source === current) stack.push(edge.target)
  }
  return true
}

/** Upstream nodes, ordered top-to-bottom (then left-to-right) as they appear on the canvas. */
function sourcesOf(graph: WorkflowGraph, nodeId: string) {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  return graph.edges.filter((edge) => edge.target === nodeId).map((edge) => byId.get(edge.source)).filter((node): node is WorkflowNode => Boolean(node))
    .sort((first, second) => first.position.y - second.position.y || first.position.x - second.position.x)
}

/** Only nodes that lead to a Download run, as in BentoPDF; everything else on the canvas is ignored. */
export function pipeline(graph: WorkflowGraph) {
  const included = new Set<string>()
  const stack = graph.nodes.filter((node) => node.kind === "output").map((node) => node.id)
  while (stack.length) {
    const id = stack.pop()!
    if (included.has(id)) continue
    included.add(id)
    for (const edge of graph.edges) if (edge.target === id) stack.push(edge.source)
  }
  const order: WorkflowNode[] = []
  const indegree = new Map([...included].map((id) => [id, graph.edges.filter((edge) => edge.target === id && included.has(edge.source)).length]))
  const ready = graph.nodes.filter((node) => indegree.get(node.id) === 0)
  while (ready.length) {
    const node = ready.shift()!
    order.push(node)
    for (const edge of graph.edges) {
      if (edge.source !== node.id || !included.has(edge.target)) continue
      indegree.set(edge.target, indegree.get(edge.target)! - 1)
      if (indegree.get(edge.target) === 0) ready.push(graph.nodes.find((candidate) => candidate.id === edge.target)!)
    }
  }
  return { order, hasCycle: order.length < included.size }
}

const placeholderFile = () => new File(["%PDF"], "check.pdf", { type: "application/pdf" })

function optionProblem(node: WorkflowNode): string | null {
  const operation = NODE_SPECS[node.kind].operation
  if (!operation || node.kind === "merge" || node.kind === "input-images") {
    if (node.kind === "input-images" && !["a4", "letter", "image"].includes(String(node.options.pageSize))) return "Choose a page size."
    return null
  }
  try {
    validatePdfJobRequest({ version: 1, jobId: "check", sessionId: "check", revision: 0, ...operation(node.options), sources: [{ id: "check", file: placeholderFile() }] })
    return null
  } catch (error) {
    return documentError(error).message
  }
}

/** Everything that would stop a run, found before any file is read. */
export function graphProblems(graph: WorkflowGraph, files: InputFiles | null = null): GraphProblem[] {
  const problems: GraphProblem[] = []
  if (!graph.name.trim()) problems.push({ message: "Give the workflow a name." })
  if (!graph.nodes.some((node) => node.kind === "output")) problems.push({ message: "Add a Download node to collect the result." })
  const { order, hasCycle } = pipeline(graph)
  if (hasCycle) problems.push({ message: "Some connections form a loop. Remove one to continue." })
  if (graph.nodes.some((node) => node.kind === "output") && !order.some((node) => !NODE_SPECS[node.kind].accepts)) {
    problems.push({ message: "Connect a PDF or Images input to a Download node." })
  }
  for (const node of order) {
    const spec = NODE_SPECS[node.kind]
    const incoming = graph.edges.filter((edge) => edge.target === node.id)
    if (spec.accepts && !incoming.length) problems.push({ nodeId: node.id, message: `${spec.label} has nothing connected before it.` })
    if (node.kind === "protect" && graph.edges.some((edge) => edge.source === node.id && graph.nodes.find((other) => other.id === edge.target)?.kind !== "output")) {
      problems.push({ nodeId: node.id, message: "Protect must connect straight to a Download; locked PDFs can’t be changed further." })
    }
    const options = optionProblem(node)
    if (options) problems.push({ nodeId: node.id, message: `${spec.label}: ${options}` })
    if (files && !spec.accepts && !(files[node.id]?.length)) problems.push({ nodeId: node.id, message: `Add files to ${spec.label}.` })
  }
  return problems
}

export type NodeStatus = "waiting" | "running" | "completed" | "failed" | "skipped" | "cancelled"
export type NodeUpdate = { nodeId: string; status: NodeStatus; detail?: string; error?: DocumentError }
export type WorkflowOutput = { nodeId: string; fileName: string; files: File[] }
export type RunJob = (request: PdfJobRequest) => Promise<PdfJobResult>

function artifactOf(result: PdfJobResult): DocumentArtifact {
  if (!("artifact" in result)) throw new DocumentJobError("INVALID_OUTPUT", "A step returned an unexpected result. Please retry.")
  return result.artifact
}

async function filesOf(artifact: DocumentArtifact) {
  if (artifact.blob.type !== "application/zip") return [new File([artifact.blob], artifact.fileName, { type: "application/pdf" })]
  // Split returns a ZIP; later nodes work on its PDFs one by one.
  const zip = await JSZip.loadAsync(await artifact.blob.arrayBuffer())
  return Promise.all(Object.values(zip.files).filter((entry) => !entry.dir).map(async (entry) => new File([new Uint8Array(await entry.async("uint8array"))], entry.name, { type: "application/pdf" })))
}

const describe = (files: File[]) => `${files.length} file${files.length === 1 ? "" : "s"}`

/**
 * Runs the graph in dependency order. Nodes given several PDFs apply to each (BentoPDF's batch rule);
 * Merge and Images input combine. A failure stops only the nodes that depend on it.
 */
export async function runWorkflow(graph: WorkflowGraph, inputs: InputFiles, run: RunJob, onUpdate: (update: NodeUpdate) => void, isCancelled: () => boolean = () => false): Promise<WorkflowOutput[]> {
  const problems = graphProblems(graph, inputs)
  if (problems.length) throw new DocumentJobError("INVALID_REQUEST", problems[0].message)
  const runId = crypto.randomUUID()
  const { order } = pipeline(graph)
  const results = new Map<string, File[] | null>()
  const outputs: WorkflowOutput[] = []
  order.forEach((node) => onUpdate({ nodeId: node.id, status: "waiting" }))

  const job = async (options: PdfOperationOptions, files: File[], revision: number) => artifactOf(await run({
    version: 1, jobId: crypto.randomUUID(), sessionId: runId, revision, ...options,
    sources: files.map((file) => ({ id: crypto.randomUUID(), file })),
  } as PdfJobRequest))

  for (const [index, node] of order.entries()) {
    const spec = NODE_SPECS[node.kind]
    if (isCancelled()) { results.set(node.id, null); onUpdate({ nodeId: node.id, status: "cancelled" }); continue }
    const upstream = sourcesOf(graph, node.id).map((source) => results.get(source.id))
    if (upstream.some((files) => files === null || files === undefined)) { results.set(node.id, null); onUpdate({ nodeId: node.id, status: "skipped" }); continue }
    const incoming = (upstream as File[][]).flat()

    onUpdate({ nodeId: node.id, status: "running" })
    try {
      let produced: File[]
      if (node.kind === "input-pdf") produced = inputs[node.id]
      else if (node.kind === "input-images") produced = await filesOf(await job(spec.operation!(node.options), inputs[node.id], index))
      else if (node.kind === "output") produced = incoming
      else if (spec.combines) produced = incoming.length === 1 ? incoming : await filesOf(await job(spec.operation!(node.options), incoming, index))
      else {
        produced = []
        for (const file of incoming) produced.push(...await filesOf(await job(spec.operation!(node.options), [file], index)))
      }
      results.set(node.id, produced)
      if (node.kind === "output") outputs.push({ nodeId: node.id, fileName: String(node.options.fileName || "output"), files: produced })
      onUpdate({ nodeId: node.id, status: "completed", detail: describe(produced) })
    } catch (error) {
      results.set(node.id, null)
      const failure = documentError(error)
      onUpdate({ nodeId: node.id, status: failure.code === "CANCELLED" ? "cancelled" : "failed", error: failure })
    }
  }
  // Report downloads in the order they appear on the canvas, top to bottom.
  const position = new Map(graph.nodes.map((node) => [node.id, node.position]))
  return outputs.sort((first, second) => position.get(first.nodeId)!.y - position.get(second.nodeId)!.y || position.get(first.nodeId)!.x - position.get(second.nodeId)!.x)
}

/** Copies a graph for saving or sharing, with Protect passwords blanked (BentoPDF does the same). */
export function forStorage(graph: WorkflowGraph): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, options: Object.fromEntries(Object.entries(node.options).map(([key, value]) => [key, SECRET_OPTIONS.includes(key) ? "" : value])) })),
  }
}

/** Reads one stored or imported graph; unknown node kinds are dropped (and counted) with their connections. */
export function parseGraph(value: unknown): (WorkflowGraph & { droppedNodes: number }) | null {
  if (!isRecord(value) || value.schemaVersion !== 2 || typeof value.id !== "string" || typeof value.name !== "string" || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null
  const nodes = value.nodes.filter((node: unknown): node is WorkflowNode => isRecord(node) && typeof node.id === "string" && NODE_KINDS.includes(node.kind as NodeKind)
    && isRecord(node.position) && Number.isFinite(node.position.x) && Number.isFinite(node.position.y) && isRecord(node.options))
    .map((node) => ({ id: node.id, kind: node.kind, position: { x: node.position.x, y: node.position.y }, options: { ...structuredClone(NODE_SPECS[node.kind].defaults), ...node.options } }))
  const ids = new Set(nodes.map((node) => node.id))
  const edges = value.edges.filter((edge: unknown): edge is WorkflowEdge => isRecord(edge) && typeof edge.id === "string" && ids.has(String(edge.source)) && ids.has(String(edge.target)))
    .map((edge) => ({ id: edge.id, source: edge.source, target: edge.target }))
  return { schemaVersion: 2, id: value.id, name: value.name, nodes, edges, savedAt: typeof value.savedAt === "string" ? value.savedAt : new Date(0).toISOString(), droppedNodes: value.nodes.length - nodes.length }
}

/** Turns a saved list recipe (the earlier builder) into the equivalent graph, without touching the original. */
export function fromListRecipe(recipe: PdfRecipe): WorkflowGraph {
  const kinds: Record<string, NodeKind> = { "pdf.rotate": "rotate", "pdf.organize": "organize", "pdf.flip": "flip", "pdf.crop": "crop", "pdf.pages-per-sheet": "pages-per-sheet", "pdf.optimize": "compress", "pdf.split": "split" }
  const nodes: WorkflowNode[] = [createNode("input-pdf", { x: 0, y: 80 }, "input")]
  if (recipe.mode === "combine") nodes.push(createNode("merge", { x: 280, y: 80 }, "merge"))
  for (const step of recipe.steps) {
    const { operation, ...options } = step
    const node = createNode(kinds[operation], { x: nodes.length * 280, y: 80 }, `step-${nodes.length}`)
    // Lossless was the meaning of a compress step saved before levels existed.
    node.options = { ...node.options, ...options, ...(operation === "pdf.optimize" && !("level" in step) ? { level: "lossless" } : {}) }
    nodes.push(node)
  }
  nodes.push(createNode("output", { x: nodes.length * 280, y: 80 }, "output"))
  nodes.at(-1)!.options.fileName = recipe.name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "output"
  const edges = nodes.slice(1).map((node, index) => ({ id: `${nodes[index].id}-${node.id}`, source: nodes[index].id, target: node.id }))
  return { schemaVersion: 2, id: recipe.id, name: recipe.name, nodes, edges, savedAt: recipe.savedAt }
}

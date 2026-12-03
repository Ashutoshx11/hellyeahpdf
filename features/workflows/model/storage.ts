/**
 * Reading, migrating, saving and sharing workflows. Every earlier format still opens:
 *   schema 2 graphs (the first canvas), schema 1 list recipes and the original scan recipes.
 * Imports are checked strictly and refused with a reason; saved entries are read leniently, so one bad
 * step never hides a whole workflow. Passwords are never saved or exported (BentoPDF blanks them too).
 *
 * Serialisation follows BentoPDF's (© BentoPDF contributors, AGPL-3.0; src/js/workflow/serialization.ts).
 */

import { isRecord } from "../../../lib/document-runtime/contracts.ts"
import { getTemplate, isNodeKind, NODE_CATALOG, type NodeKind, type TemplateDefinition } from "../../../lib/workflow/catalog.ts"
import { canConnect, createNode, edgeId, GRAPH_LIMITS, type WorkflowEdge, type WorkflowGraph, type WorkflowNode } from "./graph.ts"
import { defaultsFor, SECRET_OPTIONS, type NodeOptions } from "./nodes.ts"
import { parseRecipes, type PdfRecipe } from "./pdf-recipe.ts"

export const EXPORT_FORMAT = "hellyeah-workflow"
export const SAVED_LIMIT = 50

export type Loaded = { graph: WorkflowGraph; notes: string[] }
export type ParseResult = { ok: true; graph: WorkflowGraph; notes: string[] } | { ok: false; reason: string }

/* ------------------------------------------------------------ secrets */

/** A copy for saving or sharing, with passwords blanked. */
export function forStorage(graph: WorkflowGraph): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, options: Object.fromEntries(Object.entries(node.options).map(([key, value]) => [key, SECRET_OPTIONS.has(key) ? "" : value])) })),
  }
}

/* ------------------------------------------------------- schema 2 → 3 */

const NUMBER_FORMATS: Record<string, string> = { "{n}": "n", "{n} / {total}": "n-of-total", "Page {n}": "page-n", "Page {n} of {total}": "page-n-of-total" }

/** Option names changed when page nodes started sharing the page tools' settings. */
function migrateOptions(kind: string, options: Record<string, unknown>): NodeOptions {
  const o = options
  const defined = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))
  switch (kind) {
    case "organize": return defined({ pageOrder: o.order })
    case "flip": return defined({ flipDirection: o.direction })
    case "crop": return defined({ cropMargin: o.marginMm, pageSize: o.pageSize })
    case "pages-per-sheet": return defined({ pagesPerSheet: o.perSheet, sheetSize: o.sheet })
    case "booklet": return defined({ sheetSize: o.sheet, bookletBinding: o.binding })
    case "blank-pages": return defined({ blankWhere: o.where, blankEvery: o.every })
    case "split-halves": return defined({ halvesCut: o.cut })
    case "split": return defined({ splitMode: o.mode === "ranges" ? "custom" : o.mode === undefined ? undefined : "every", pageRange: o.ranges })
    case "delete-pages": return defined({ removePages: o.pages })
    case "watermark": return defined({ watermarkText: o.text, watermarkLayout: o.layout, watermarkOpacity: o.opacity })
    case "page-numbers": return defined({ numberFormat: typeof o.format === "string" ? NUMBER_FORMATS[o.format] ?? "page-n-of-total" : undefined, numberPosition: o.position })
    case "compress": return defined({ compression: o.level })
    case "input-images": return {}
    default: return { ...o }
  }
}

type RawNode = { id: string; kind: string; position: { x: number; y: number }; options: Record<string, unknown> }

function rawNodes(value: unknown[]): { nodes: RawNode[]; invalid: number } {
  const nodes = value.filter((node): node is RawNode => isRecord(node) && typeof node.id === "string" && node.id.length > 0 && node.id.length <= 100 && typeof node.kind === "string"
    && isRecord(node.position) && Number.isFinite(node.position.x) && Number.isFinite(node.position.y) && (node.options === undefined || isRecord(node.options)))
  return { nodes: nodes.map((node) => ({ ...node, options: (node.options ?? {}) as Record<string, unknown> })), invalid: value.length - nodes.length }
}

/** Turns a schema 2 graph's parts into schema 3: new option names, explicit input sockets, and the old
 * images input (which made a PDF itself) split into an Image input and an Images to PDF node. */
function fromSchema2(nodes: RawNode[], edges: Array<{ id?: unknown; source: string; target: string }>) {
  const migrated: RawNode[] = []
  const renamed = new Map<string, string>()
  for (const node of nodes) {
    migrated.push({ ...node, options: migrateOptions(node.kind, node.options) })
    if (node.kind === "input-images") {
      const pdfId = `${node.id}-pdf`
      migrated.push({ id: pdfId, kind: "images-to-pdf", position: { x: node.position.x + 260, y: node.position.y + 140 }, options: { pageSize: node.options.pageSize ?? "a4", margin: node.options.margin ?? "small" } })
      renamed.set(node.id, pdfId)
    }
  }
  const migratedEdges = edges.map((edge) => ({ source: renamed.get(edge.source) ?? edge.source, target: edge.target, targetHandle: "in" }))
  for (const [imagesId, pdfId] of renamed) migratedEdges.push({ source: imagesId, target: pdfId, targetHandle: "in" })
  return { nodes: migrated, edges: migratedEdges }
}

/* ------------------------------------------------------------- parsing */

function build(id: string, name: string, savedAt: string, nodes: RawNode[], edges: Array<{ source: string; target: string; targetHandle: string }>, strict: boolean): ParseResult {
  const notes: string[] = []
  if (nodes.length > GRAPH_LIMITS.maximumNodes) return { ok: false, reason: `This workflow has ${nodes.length} nodes; the limit is ${GRAPH_LIMITS.maximumNodes}.` }
  if (edges.length > GRAPH_LIMITS.maximumEdges) return { ok: false, reason: `This workflow has ${edges.length} connections; the limit is ${GRAPH_LIMITS.maximumEdges}.` }
  const ids = new Set<string>()
  for (const node of nodes) {
    if (ids.has(node.id)) return { ok: false, reason: "Two nodes in this file share an id, so its connections can’t be trusted." }
    ids.add(node.id)
  }
  const unknown = nodes.filter((node) => !isNodeKind(node.kind))
  if (unknown.length && strict) return { ok: false, reason: `It uses a step this version doesn’t have: “${unknown[0].kind}”.` }
  if (unknown.length) notes.push(`${unknown.length} step${unknown.length === 1 ? " this version can’t run was" : "s this version can’t run were"} left out.`)
  const known: WorkflowNode[] = nodes.filter((node) => isNodeKind(node.kind)).map((node) => {
    const kind = node.kind as NodeKind
    // Settings from the file override the defaults; anything the node doesn't have is dropped.
    const defaults = defaultsFor(kind)
    const options = Object.fromEntries(Object.keys(defaults).map((key) => [key, node.options[key] !== undefined ? structuredClone(node.options[key]) : defaults[key]]))
    return { id: node.id, kind, position: { x: Math.round(node.position.x), y: Math.round(node.position.y) }, options }
  })
  const graph: WorkflowGraph = { schemaVersion: 3, id, name: name.slice(0, 120), nodes: known, edges: [], savedAt }
  let dropped = 0
  for (const edge of edges) {
    const check = canConnect(graph, edge)
    if (check.ok) graph.edges.push({ id: edgeId(edge.source, edge.target, edge.targetHandle), ...edge })
    else if (strict && known.some((node) => node.id === edge.source) && known.some((node) => node.id === edge.target)) return { ok: false, reason: `One of its connections isn’t allowed: ${check.reason}` }
    else dropped += 1
  }
  if (dropped && !unknown.length) notes.push(`${dropped} connection${dropped === 1 ? " that no longer fits was" : "s that no longer fit were"} left out.`)
  return { ok: true, graph, notes }
}

/** Reads a stored or imported graph of schema 2 or 3. `strict` (imports) refuses anything it can't keep. */
export function parseGraph(value: unknown, { strict = false } = {}): ParseResult {
  if (!isRecord(value)) return { ok: false, reason: "That file isn’t a HellYeah workflow." }
  if (value.schemaVersion === 1 && Array.isArray(value.steps)) {
    const [recipe] = parseRecipes(JSON.stringify([value]))
    if (!recipe) return { ok: false, reason: "That recipe couldn’t be read." }
    if (strict && recipe.droppedSteps) return { ok: false, reason: "It uses a step this version doesn’t have." }
    return { ok: true, graph: fromListRecipe(recipe), notes: recipe.droppedSteps ? [`${recipe.droppedSteps} unsupported step${recipe.droppedSteps === 1 ? " was" : "s were"} left out.`] : [] }
  }
  if (value.schemaVersion !== 2 && value.schemaVersion !== 3) {
    return { ok: false, reason: typeof value.schemaVersion === "number" && value.schemaVersion > 3 ? "It was made by a newer version of HellYeah. Update and try again." : "That file isn’t a HellYeah workflow." }
  }
  if (typeof value.id !== "string" || typeof value.name !== "string" || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return { ok: false, reason: "That file isn’t a HellYeah workflow: its nodes or connections are missing." }
  const { nodes, invalid } = rawNodes(value.nodes)
  if (invalid && strict) return { ok: false, reason: "Some of its nodes are damaged (missing an id, a kind or a position)." }
  const rawEdges = value.edges.filter((edge: unknown): edge is { source: string; target: string; targetHandle?: string } => isRecord(edge) && typeof edge.source === "string" && typeof edge.target === "string")
  if (rawEdges.length < value.edges.length && strict) return { ok: false, reason: "Some of its connections are damaged." }
  const savedAt = typeof value.savedAt === "string" ? value.savedAt : new Date(0).toISOString()
  if (value.schemaVersion === 2) {
    const migrated = fromSchema2(nodes, rawEdges)
    return build(value.id, value.name, savedAt, migrated.nodes, migrated.edges, strict)
  }
  return build(value.id, value.name, savedAt, nodes, rawEdges.map((edge) => ({ source: edge.source, target: edge.target, targetHandle: typeof edge.targetHandle === "string" ? edge.targetHandle : "in" })), strict)
}

/** A recipe from the list builder (schema 1) as the equivalent graph; the original is never rewritten. */
export function fromListRecipe(recipe: PdfRecipe): WorkflowGraph {
  const kinds: Record<string, string> = { "pdf.rotate": "rotate", "pdf.organize": "organize", "pdf.flip": "flip", "pdf.crop": "crop", "pdf.pages-per-sheet": "pages-per-sheet", "pdf.optimize": "compress", "pdf.split": "split" }
  const nodes: RawNode[] = [{ id: "input", kind: "input-pdf", position: { x: 0, y: 80 }, options: {} }]
  if (recipe.mode === "combine") nodes.push({ id: "merge", kind: "merge", position: { x: 300, y: 80 }, options: {} })
  for (const step of recipe.steps) {
    const { operation, ...options } = step
    // Lossless was the meaning of a compress step saved before levels existed.
    nodes.push({ id: `step-${nodes.length}`, kind: kinds[operation], position: { x: nodes.length * 300, y: 80 }, options: { ...options, ...(operation === "pdf.optimize" && !("level" in step) ? { level: "lossless" } : {}) } })
  }
  const fileName = recipe.name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "output"
  nodes.push({ id: "output", kind: "output", position: { x: nodes.length * 300, y: 80 }, options: { fileName } })
  const edges = nodes.slice(1).map((node, index) => ({ source: nodes[index].id, target: node.id }))
  const migrated = fromSchema2(nodes, edges)
  const result = build(recipe.id, recipe.name, recipe.savedAt, migrated.nodes, migrated.edges, false)
  if (!result.ok) throw new Error(result.reason)
  return result.graph
}

/** The original scan recipes: capture or import images, then grayscale, compress and export a PDF. */
export function fromScanRecipe(value: unknown): Loaded | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string" || !Array.isArray(value.steps)) return null
  const steps = new Set(value.steps.filter((step): step is string => typeof step === "string"))
  const chain: Array<[string, NodeKind, NodeOptions?]> = [["images", "input-images"], ["pdf", "images-to-pdf"]]
  if (steps.has("grayscale")) chain.push(["grayscale", "grayscale"])
  if (steps.has("compress")) chain.push(["compress", "compress"])
  chain.push(["output", "output", { fileName: value.name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "scan" }])
  const nodes = chain.map(([id, kind, options], index) => ({ ...createNode(kind, { x: index * 300, y: 80 }, id), ...(options ? { options: { ...defaultsFor(kind), ...options } } : {}) }))
  const edges: WorkflowEdge[] = nodes.slice(1).map((node, index) => ({ id: edgeId(nodes[index].id, node.id, "in"), source: nodes[index].id, target: node.id, targetHandle: "in" }))
  const notes = steps.has("rotate") ? ["“Review & rotate” happens by hand in Scan Document, so it isn’t a step here."] : []
  return { graph: { schemaVersion: 3, id: `scan:${value.id}`, name: value.name, nodes, edges, savedAt: typeof value.savedAt === "string" ? value.savedAt : new Date(0).toISOString() }, notes }
}

/* -------------------------------------------------------- import/export */

/** The JSON a person downloads to share a workflow. */
export function exportJson(graph: WorkflowGraph) {
  return JSON.stringify({ format: EXPORT_FORMAT, ...forStorage(graph) }, null, 2)
}

/** Reads a shared file, refusing anything it can't open in full, with the reason. */
export function importJson(text: string): ParseResult {
  if (text.length > 2_000_000) return { ok: false, reason: "That file is too large to be a workflow." }
  let value: unknown
  try { value = JSON.parse(text) } catch { return { ok: false, reason: "That file isn’t valid JSON." } }
  if (isRecord(value) && value.format !== undefined && value.format !== EXPORT_FORMAT) return { ok: false, reason: "That file isn’t a HellYeah workflow." }
  const parsed = parseGraph(value, { strict: true })
  if (!parsed.ok) return parsed
  // An imported copy never replaces a saved workflow by accident.
  return { ok: true, graph: { ...forStorage(parsed.graph), id: crypto.randomUUID() }, notes: parsed.notes }
}

/* -------------------------------------------------------- saved library */

function rawList(raw: string | null): unknown[] {
  try {
    const value = JSON.parse(raw ?? "[]")
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

const sameId = (id: string) => (item: unknown) => isRecord(item) && item.id === id

/** Saves (or replaces) one workflow, newest first, leaving every other entry exactly as stored. */
export function upsertSaved(raw: string | null, graph: WorkflowGraph, now = new Date()): { raw: string; graph: WorkflowGraph } | { error: string } {
  const others = rawList(raw).filter((item) => !sameId(graph.id)(item))
  if (others.length >= SAVED_LIMIT) return { error: `You can keep up to ${SAVED_LIMIT} workflows. Delete one first.` }
  const stored = forStorage({ ...graph, name: graph.name.trim() || "Untitled workflow", savedAt: now.toISOString() })
  return { raw: JSON.stringify([stored, ...others]), graph: stored }
}

export function removeSaved(raw: string | null, id: string) {
  return JSON.stringify(rawList(raw).filter((item) => !sameId(id)(item)))
}

export function renameSaved(raw: string | null, id: string, name: string) {
  const trimmed = name.trim().slice(0, 120)
  if (!trimmed) return null
  return JSON.stringify(rawList(raw).map((item) => sameId(id)(item) ? { ...(item as object), name: trimmed } : item))
}

export function duplicateSaved(raw: string | null, id: string, now = new Date()): string | { error: string } | null {
  const list = rawList(raw)
  const original = list.find(sameId(id))
  if (!original || !isRecord(original)) return null
  if (list.length >= SAVED_LIMIT) return { error: `You can keep up to ${SAVED_LIMIT} workflows. Delete one first.` }
  const copy = { ...structuredClone(original), id: crypto.randomUUID(), name: `${String(original.name)} copy`.slice(0, 120), savedAt: now.toISOString() }
  return JSON.stringify([copy, ...list])
}

/** Opens a saved entry by id: node workflows first, then list recipes, then scan recipes ("scan:<id>"). */
export function loadSaved(stores: { saved: string | null; listRecipes: string | null; scanRecipes: string | null }, id: string): Loaded | { error: string } {
  const graph = rawList(stores.saved).find(sameId(id))
  if (graph) {
    const parsed = parseGraph(graph)
    return parsed.ok ? { graph: parsed.graph, notes: parsed.notes } : { error: parsed.reason }
  }
  const recipe = parseRecipes(stores.listRecipes).find((item) => item.id === id)
  if (recipe) {
    const notes = [recipe.droppedSteps ? `${recipe.droppedSteps} unsupported step${recipe.droppedSteps === 1 ? " was" : "s were"} left out.` : "", "Opened from the earlier list builder; saving keeps it as a workflow."].filter(Boolean)
    return { graph: fromListRecipe(recipe), notes }
  }
  if (id.startsWith("scan:")) {
    const scan = rawList(stores.scanRecipes).find(sameId(id.slice(5)))
    const loaded = scan ? fromScanRecipe(scan) : null
    if (loaded) return loaded
  }
  return { error: "That workflow isn’t saved on this device any more." }
}

/* ------------------------------------------------------------ templates */

/** A fresh workflow from a template, with every setting the template leaves out at its default. */
export function fromTemplate(template: TemplateDefinition): WorkflowGraph {
  const nodes = template.nodes.map((item) => ({ ...createNode(item.kind, { x: item.x, y: item.y }, item.id), options: { ...defaultsFor(item.kind), ...structuredClone(item.options ?? {}) } }))
  const edges = template.edges.map((edge) => ({ id: edgeId(edge.source, edge.target, edge.targetHandle ?? "in"), source: edge.source, target: edge.target, targetHandle: edge.targetHandle ?? "in" }))
  return { schemaVersion: 3, id: crypto.randomUUID(), name: template.name, nodes, edges, savedAt: new Date(0).toISOString() }
}

export function templateGraph(id: string) {
  const template = getTemplate(id)
  return template ? fromTemplate(template) : null
}

/** Which input nodes a graph has, so the studio page can say what a workflow starts from. */
export function inputKinds(graph: WorkflowGraph) {
  return [...new Set(graph.nodes.filter((node) => NODE_CATALOG[node.kind].inputs.length === 0).map((node) => node.kind))]
}

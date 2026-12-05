/**
 * A workflow is a graph of nodes joined by typed connections. This module creates nodes, decides which
 * connections are allowed (and says why not), finds everything that would stop a run, and orders the nodes
 * for running. Pure functions; the canvas and the tests share them.
 *
 * Adapted from BentoPDF's workflow engine (© BentoPDF contributors, AGPL-3.0; src/js/workflow/engine.ts):
 * only nodes that lead to an output run, in topological order, and an encrypted PDF can only be downloaded.
 */

import { DATA_TYPE_LABEL, NODE_CATALOG, type DataType, type InputSocket, type NodeKind } from "../../../lib/workflow/catalog.ts"
import { defaultsFor, nodeName, optionProblem, type NodeOptions } from "./nodes.ts"

export type WorkflowNode = { id: string; kind: NodeKind; position: { x: number; y: number }; options: NodeOptions }
export type WorkflowEdge = { id: string; source: string; target: string; targetHandle: string }
export type WorkflowGraph = { schemaVersion: 3; id: string; name: string; nodes: WorkflowNode[]; edges: WorkflowEdge[]; savedAt: string }
export type InputFiles = Record<string, File[]>

export const GRAPH_LIMITS = { maximumNodes: 200, maximumEdges: 400 } as const

export function createNode(kind: NodeKind, position: { x: number; y: number }, id: string = crypto.randomUUID()): WorkflowNode {
  return { id, kind, position: { x: Math.round(position.x), y: Math.round(position.y) }, options: defaultsFor(kind) }
}

export const edgeId = (source: string, target: string, targetHandle: string) => `${source}->${target}:${targetHandle}`

export function emptyGraph(name = "Untitled workflow"): WorkflowGraph {
  return { schemaVersion: 3, id: crypto.randomUUID(), name, nodes: [], edges: [], savedAt: new Date(0).toISOString() }
}

/** The canvas a new builder starts with: PDF input → Merge → Compress → Download. */
export function starterGraph(): WorkflowGraph {
  const nodes = [
    createNode("input-pdf", { x: 0, y: 80 }, "input"),
    createNode("merge", { x: 300, y: 80 }, "merge"),
    createNode("compress", { x: 600, y: 80 }, "compress"),
    createNode("output", { x: 900, y: 80 }, "output"),
  ]
  const edges = [["input", "merge"], ["merge", "compress"], ["compress", "output"]].map(([source, target]) => ({ id: edgeId(source, target, "in"), source, target, targetHandle: "in" }))
  return { schemaVersion: 3, id: crypto.randomUUID(), name: "New workflow", nodes, edges, savedAt: new Date(0).toISOString() }
}

/* ------------------------------------------------------------ sockets */

export const outputType = (kind: NodeKind): DataType | null => NODE_CATALOG[kind].output
export const socketOf = (kind: NodeKind, handle: string): InputSocket | undefined => NODE_CATALOG[kind].inputs.find((socket) => socket.id === handle)

export function socketAccepts(socket: InputSocket, type: DataType) {
  return socket.accepts === "any" || socket.accepts.includes(type)
}

export function socketLabel(socket: InputSocket) {
  return socket.accepts === "any" ? "any files" : socket.accepts.map((type) => DATA_TYPE_LABEL[type]).join(" or ")
}

/** A node that turns one type into another, to suggest when a connection doesn't fit. */
function converterFor(from: DataType, to: DataType | "any") {
  if (from === "image" && to === "pdf") return "Images to PDF"
  if (from === "pdf" && to === "image") return "PDF to images"
  if (from === "pdf" && to === "text") return "PDF to text"
  return null
}

export type Connection = { source: string; target: string; targetHandle?: string | null }
export type ConnectCheck = { ok: true } | { ok: false; reason: string }

/** Whether a connection may be drawn, and why not: the right types, no repeats, no loops. */
export function canConnect(graph: Pick<WorkflowGraph, "nodes" | "edges">, connection: Connection): ConnectCheck {
  const handle = connection.targetHandle ?? "in"
  const from = graph.nodes.find((node) => node.id === connection.source)
  const to = graph.nodes.find((node) => node.id === connection.target)
  if (!from || !to) return { ok: false, reason: "That node no longer exists." }
  if (from.id === to.id) return { ok: false, reason: "A node can’t connect to itself." }
  const type = outputType(from.kind)
  if (!type) return { ok: false, reason: `${nodeName(from.kind)} ends a branch; nothing comes out of it.` }
  const socket = socketOf(to.kind, handle)
  if (!socket) return { ok: false, reason: `${nodeName(to.kind)} has no input to connect to.` }
  if (!socketAccepts(socket, type)) {
    const accepted = socket.accepts === "any" ? "any" : socket.accepts[0]
    const converter = converterFor(type, accepted)
    return { ok: false, reason: `${nodeName(to.kind)} takes ${socketLabel(socket)}, not ${DATA_TYPE_LABEL[type]}.${converter ? ` Add “${converter}” between them.` : ""}` }
  }
  if (graph.edges.some((edge) => edge.source === from.id && edge.target === to.id && edge.targetHandle === handle)) return { ok: false, reason: "These are already connected." }
  if (!socket.many && graph.edges.some((edge) => edge.target === to.id && edge.targetHandle === handle)) {
    return { ok: false, reason: `${nodeName(to.kind)}’s ${socket.label} input takes one connection. Use Merge PDFs to combine several.` }
  }
  if (reachable(graph.edges, to.id, from.id)) return { ok: false, reason: "That would make a loop." }
  return { ok: true }
}

function reachable(edges: WorkflowEdge[], from: string, to: string) {
  const stack = [from]
  const seen = new Set<string>()
  while (stack.length) {
    const current = stack.pop()!
    if (current === to) return true
    if (seen.has(current)) continue
    seen.add(current)
    for (const edge of edges) if (edge.source === current) stack.push(edge.target)
  }
  return false
}

/* ------------------------------------------------------------- ordering */

const byPosition = (first: WorkflowNode, second: WorkflowNode) => first.position.y - second.position.y || first.position.x - second.position.x

/** Upstream nodes on one input, top to bottom as they sit on the canvas (Merge's order). */
export function sourcesOf(graph: WorkflowGraph, nodeId: string, handle?: string) {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  return graph.edges.filter((edge) => edge.target === nodeId && (handle === undefined || edge.targetHandle === handle))
    .map((edge) => byId.get(edge.source)).filter((node): node is WorkflowNode => Boolean(node))
    .sort(byPosition)
}

/**
 * The nodes a run executes: everything that leads to a download, in dependency order (ties go top to bottom).
 * Nodes that lead nowhere are left out, as in BentoPDF.
 */
export function pipeline(graph: WorkflowGraph) {
  const included = new Set<string>()
  const stack = graph.nodes.filter((node) => NODE_CATALOG[node.kind].output === null).map((node) => node.id)
  while (stack.length) {
    const id = stack.pop()!
    if (included.has(id)) continue
    included.add(id)
    for (const edge of graph.edges) if (edge.target === id) stack.push(edge.source)
  }
  const indegree = new Map([...included].map((id) => [id, graph.edges.filter((edge) => edge.target === id && included.has(edge.source)).length]))
  const ready = graph.nodes.filter((node) => indegree.get(node.id) === 0).sort(byPosition)
  const order: WorkflowNode[] = []
  while (ready.length) {
    const node = ready.shift()!
    order.push(node)
    for (const edge of graph.edges) {
      if (edge.source !== node.id || !included.has(edge.target)) continue
      indegree.set(edge.target, indegree.get(edge.target)! - 1)
      if (indegree.get(edge.target) === 0) {
        ready.push(graph.nodes.find((candidate) => candidate.id === edge.target)!)
        ready.sort(byPosition)
      }
    }
  }
  return { order, included, hasCycle: order.length < included.size }
}

/* ------------------------------------------------------------- problems */

export type GraphProblem = { nodeId?: string; message: string; severity: "error" | "warning" }

const isInput = (kind: NodeKind) => NODE_CATALOG[kind].inputs.length === 0
const isOutput = (kind: NodeKind) => NODE_CATALOG[kind].output === null

/**
 * Everything that would stop a run (errors), and nodes that won't run (warnings), found before any file is
 * read. With `files`, empty inputs count too.
 */
export function graphProblems(graph: WorkflowGraph, files: InputFiles | null = null): GraphProblem[] {
  const problems: GraphProblem[] = []
  const error = (message: string, nodeId?: string) => problems.push({ message, severity: "error", ...(nodeId ? { nodeId } : {}) })
  if (!graph.name.trim()) error("Give the workflow a name.")
  if (!graph.nodes.some((node) => isOutput(node.kind))) error("Add a Download node to collect the result.")
  const { order, included, hasCycle } = pipeline(graph)
  if (hasCycle) error("Some connections form a loop. Remove one to continue.")
  if (graph.nodes.some((node) => isOutput(node.kind)) && !order.some((node) => isInput(node.kind))) error("Connect an input to a Download node.")
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))

  for (const node of graph.nodes) {
    const name = nodeName(node.kind)
    if (!included.has(node.id)) {
      problems.push({ nodeId: node.id, severity: "warning", message: `${name} isn’t connected to a Download, so it won’t run.` })
      continue
    }
    const sockets = NODE_CATALOG[node.kind].inputs
    for (const socket of sockets) {
      const incoming = graph.edges.filter((edge) => edge.target === node.id && edge.targetHandle === socket.id)
      if (!incoming.length) error(sockets.length > 1 ? `${name} needs something connected to ${socket.label}.` : `${name} has nothing connected before it.`, node.id)
      if (!socket.many && incoming.length > 1) error(`${name}’s ${socket.label} input takes one connection.`, node.id)
      for (const edge of incoming) {
        const type = byId.get(edge.source) ? outputType(byId.get(edge.source)!.kind) : null
        if (!type || !socketAccepts(socket, type)) error(`${name} takes ${socketLabel(socket)}${type ? `, not ${DATA_TYPE_LABEL[type]}` : ""}.`, node.id)
      }
    }
    if (graph.edges.some((edge) => edge.target === node.id && !sockets.some((socket) => socket.id === edge.targetHandle))) error(`${name} has a connection to an input it doesn’t have.`, node.id)
    if (node.kind === "protect" && graph.edges.some((edge) => edge.source === node.id && !isOutput(byId.get(edge.target)?.kind ?? "output"))) {
      error("Protect must connect straight to a Download; a locked PDF can’t be changed further.", node.id)
    }
    const options = optionProblem(node.kind, node.options)
    if (options) error(`${name}: ${options}`, node.id)
    if (files && isInput(node.kind) && !files[node.id]?.length) error(`Add files to ${name}.`, node.id)
  }
  return problems
}

export const blockingProblems = (problems: GraphProblem[]) => problems.filter((problem) => problem.severity === "error")

const FOLDER_EXTENSIONS: Partial<Record<WorkflowNode["kind"], string[]>> = {
  "input-pdf": ["pdf"],
  "input-images": ["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"],
}

/** Where a file sits in the chosen folder ("scans/b2.pdf"), or just its name. */
const folderPath = (file: File) => file.webkitRelativePath || file.name

/**
 * The files in a chosen folder that an input node can take, in natural path order. Hidden files and anything in a
 * hidden folder (.git, .Trash) or a macOS __MACOSX folder are left out.
 */
export function filesFromFolder(kind: WorkflowNode["kind"], files: File[]): File[] {
  const extensions = FOLDER_EXTENSIONS[kind]
  return files
    .filter((file) => {
      const parts = folderPath(file).split("/")
      if (parts.some((part) => part.startsWith(".") || part === "__MACOSX")) return false
      return !extensions || extensions.includes(file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "")
    })
    .sort((first, second) => folderPath(first).localeCompare(folderPath(second), undefined, { numeric: true }))
}

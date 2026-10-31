"use client"

import "@xyflow/react/dist/style.css"

import * as React from "react"
import {
  Background, Controls, Handle, MiniMap, Panel, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type NodeProps,
} from "@xyflow/react"
import {
  Check, CircleAlert, CircleDashed, Download, FileDown, FileUp, FolderOpen, ImagePlus, LoaderCircle, Play, Plus, Save, Search, Square, Trash2, Upload, X,
} from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validateImageSources, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { parseRecipes } from "../model/pdf-recipe"
import {
  NODE_KINDS, NODE_SPECS, canConnect, createNode, forStorage, fromListRecipe, graphProblems, parseGraph, runWorkflow, starterGraph,
  type GraphProblem, type NodeCategory, type NodeKind, type NodeStatus, type WorkflowGraph, type WorkflowNode, type WorkflowOutput,
} from "../model/workflow-graph"

const STORAGE_KEY = "hell-yeah-pdf-workflow-graphs"
const LEGACY_KEY = "hell-yeah-pdf-pdf-recipes"
const CATEGORIES: NodeCategory[] = ["Input", "Organize", "Edit", "Optimize", "Secure", "Output"]
const categoryColor: Record<NodeCategory, string> = {
  Input: "bg-sky-500", Organize: "bg-amber-500", Edit: "bg-orange-500", Optimize: "bg-emerald-500", Secure: "bg-rose-500", Output: "bg-violet-500",
}

type FileMap = Record<string, File[]>
type StatusMap = Record<string, { status: NodeStatus; detail?: string; error?: string }>

/** The top strip shared with the scan recipe tab, matching the GST workspaces. */
export const workspaceHeader = "relative z-20 flex min-h-12 flex-wrap items-center gap-2 border-b border-black/10 px-3 py-2 dark:border-white/[0.07] md:px-4"
const paneBorder = "border-black/10 dark:border-white/[0.07]"

// The open graph stays in memory while moving between tools, and as a draft (passwords blanked) for reloads.
// Its files, results and selection are kept like any other tool's (see useToolMemory).
const DRAFT_KEY = "hell-yeah-pdf-workflow-draft"
const session: { graph: WorkflowGraph | null } = { graph: null }
// A run left behind by navigating away was cancelled with its worker, so it isn't shown as still running.
const settledStatuses = (statuses: StatusMap): StatusMap => Object.fromEntries(Object.entries(statuses)
  .map(([id, item]) => [id, item.status === "running" || item.status === "waiting" ? { status: "cancelled" as const } : item]))

function readDraft() {
  try { return parseGraph(JSON.parse(readStore(DRAFT_KEY) ?? "null")) } catch { return null }
}
type CardData = { node: WorkflowNode; summary: string; status?: NodeStatus; detail?: string; problem?: string }
type CardNode = Node<CardData, "step">

function readStore(key: string) {
  try { return window.localStorage.getItem(key) } catch { return null }
}

function slug(value: string) {
  return value.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "workflow"
}

function summary(node: WorkflowNode, files: File[]) {
  const o = node.options
  const count = (word: string) => files.length ? `${files.length} ${word}${files.length === 1 ? "" : "s"}` : "No files yet"
  switch (node.kind) {
    case "input-pdf": return count("PDF")
    case "input-images": return `${count("image")} · ${String(o.pageSize).toUpperCase()}`
    case "merge": return "Top to bottom"
    case "rotate": return `${o.rotation}° clockwise`
    case "organize": return `Pages ${o.order || "—"}`
    case "flip": return o.direction === "vertical" ? "Vertical" : "Horizontal"
    case "crop": return `${o.marginMm} mm · ${o.pageSize === "original" ? "keep size" : String(o.pageSize).toUpperCase()}`
    case "pages-per-sheet": return `${o.perSheet} per sheet · ${o.sheet === "letter" ? "Letter" : "A4"}`
    case "booklet": return `${o.sheet === "letter" ? "Letter" : "A4"} · ${o.binding === "right" ? "right" : "left"} binding`
    case "blank-pages": return o.where === "every" ? `After every ${o.every || "—"} pages` : o.where === "start" ? "One at the start" : "One at the end"
    case "split-halves": return o.cut === "horizontal" ? "Top and bottom" : "Left and right"
    case "split": return o.mode === "every" ? "Every page" : `Ranges ${o.ranges || "—"}`
    case "compress": return String(o.level).replace(/^./, (letter) => letter.toUpperCase())
    case "protect": return o.password ? "Password set" : "Needs a password"
    case "delete-pages": return `Remove ${o.pages || "—"}`
    case "reverse": return "Last page first"
    case "watermark": return `“${o.text || "—"}”${o.layout === "tile" ? " · tiled" : ""}`
    case "page-numbers": return String(o.format || "—").replace("{n}", "1").replace("{total}", "N")
    case "flatten": return "Forms and comments"
    case "grayscale": return "Shades of grey"
    case "invert": return "Light and dark swapped"
    case "remove-annotations": return o.keepLinks ? "Keeps links" : "Removes links too"
    case "repair": return "Rebuild the file"
    case "remove-metadata": return "Title, author, dates"
    case "output": return `${o.fileName || "output"}.pdf / .zip`
  }
}

const statusLabel: Record<NodeStatus, string> = { waiting: "Waiting", running: "Running", completed: "Done", failed: "Failed", skipped: "Skipped", cancelled: "Cancelled" }

function StepCard({ data, selected }: NodeProps<CardNode>) {
  const spec = NODE_SPECS[data.node.kind]
  const status = data.status
  const Icon = status === "running" ? LoaderCircle : status === "completed" ? Check : status === "failed" ? CircleAlert : CircleDashed
  return (
    <div
      data-node-kind={data.node.kind}
      data-node-status={status ?? "idle"}
      className={`w-[200px] rounded-xl border bg-card px-3 py-2.5 text-left shadow-sm ${selected ? "border-foreground" : data.problem ? "border-amber-500" : "border-border"}`}
    >
      {spec.accepts && <Handle type="target" position={Position.Left} className="!size-3 !border-2 !border-background !bg-foreground" />}
      <div className="flex items-center gap-2">
        <span className={`size-2 shrink-0 rounded-full ${categoryColor[spec.category]}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">{spec.label}</span>
        {status && <span className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-medium ${status === "failed" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : status === "completed" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
          <Icon className={`size-2.5 ${status === "running" ? "animate-spin" : ""}`} aria-hidden="true" />{statusLabel[status]}
        </span>}
      </div>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{status === "completed" && data.detail ? data.detail : data.summary}</p>
      {data.problem && <p className="mt-1 line-clamp-2 text-[10px] leading-3 text-amber-700 dark:text-amber-300">{data.problem}</p>}
      {spec.emits && <Handle type="source" position={Position.Right} className="!size-3 !border-2 !border-background !bg-foreground" />}
    </div>
  )
}

const nodeTypes = { step: StepCard }

// The canvas follows the same `dark` class on <html> that styles the rest of the app.
function subscribeToTheme(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}
const isDark = () => document.documentElement.classList.contains("dark")

export function WorkflowCanvas({ title }: { title: React.ReactNode }) {
  return <ReactFlowProvider><Canvas title={title} /></ReactFlowProvider>
}

function Canvas({ title }: { title: React.ReactNode }) {
  const dark = React.useSyncExternalStore(subscribeToTheme, isDark, () => true)
  const flow = useReactFlow()
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const [graph, setGraph] = React.useState<WorkflowGraph>(() => session.graph ?? starterGraph())
  const [files, setFiles] = useToolMemory<FileMap>("workflow-builder:files", {})
  const [selectedId, setSelectedId] = useToolMemory<string | null>("workflow-builder:selected", null)
  const [statuses, setStatuses] = useToolMemory<StatusMap>("workflow-builder:statuses", {}, { keep: settledStatuses })
  const [outputs, setOutputs] = useToolMemory<WorkflowOutput[]>("workflow-builder:outputs", [])
  const [running, setRunning] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const [showProblems, setShowProblems] = React.useState(false)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState("")
  const [loadOpen, setLoadOpen] = React.useState(false)
  const [savedVersion, setSavedVersion] = React.useState(0)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const cancelledRef = React.useRef(false)
  const importRef = React.useRef<HTMLInputElement>(null)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  React.useEffect(() => () => { cancelledRef.current = true; clientRef.current?.dispose() }, [])
  const client = () => (clientRef.current ??= new PdfWorkerClient())

  // After a reload there is nothing in memory, so the draft is restored once the page is on screen.
  React.useEffect(() => {
    if (session.graph) return
    const draft = readDraft()
    if (!draft || !draft.nodes.length) return
    setGraph({ schemaVersion: 2, id: draft.id, name: draft.name, nodes: draft.nodes, edges: draft.edges, savedAt: draft.savedAt })
    window.setTimeout(() => flow.fitView({ padding: 0.08, maxZoom: 1 }), 0)
  }, [flow])

  React.useEffect(() => {
    session.graph = graph
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(forStorage(graph))) } catch { /* storage blocked: memory still has it */ }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [graph])

  const problems = graphProblems(graph, files)
  const problemByNode = new Map<string, string>()
  for (const problem of problems) if (problem.nodeId && !problemByNode.has(problem.nodeId)) problemByNode.set(problem.nodeId, problem.message)
  const selected = graph.nodes.find((node) => node.id === selectedId) ?? null

  const nodes: CardNode[] = graph.nodes.map((node) => ({
    id: node.id, type: "step", position: node.position, selected: node.id === selectedId,
    data: {
      node, summary: summary(node, files[node.id] ?? []),
      status: statuses[node.id]?.status, detail: statuses[node.id]?.detail,
      problem: showProblems ? problemByNode.get(node.id) : undefined,
    },
  }))
  const edges: Edge[] = graph.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, animated: statuses[edge.target]?.status === "running" }))

  function edited() {
    if (running) return
    setStatuses({})
    setOutputs([])
    setError(null)
    setNotice(null)
  }

  function updateGraph(change: (current: WorkflowGraph) => WorkflowGraph) {
    setGraph(change)
    edited()
  }

  function onNodesChange(changes: NodeChange<CardNode>[]) {
    for (const change of changes) {
      if (change.type === "select" && change.selected) setSelectedId(change.id)
      if (change.type === "position" && change.position) {
        const { id, position } = change
        setGraph((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === id ? { ...node, position } : node) }))
      }
      if (change.type === "remove" && !running) removeNode(change.id)
    }
  }

  function onEdgesChange(changes: EdgeChange[]) {
    const removed = new Set(changes.filter((change) => change.type === "remove").map((change) => change.id))
    if (removed.size && !running) updateGraph((current) => ({ ...current, edges: current.edges.filter((edge) => !removed.has(edge.id)) }))
  }

  function onConnect(connection: Connection) {
    if (running || !canConnect(graph, connection.source, connection.target)) return
    updateGraph((current) => ({ ...current, edges: [...current.edges, { id: `${connection.source}-${connection.target}`, source: connection.source, target: connection.target }] }))
  }

  /** Next to the selected node (or below everything), stepping down until nothing overlaps. */
  function freeSpot() {
    const anchor = graph.nodes.find((node) => node.id === selectedId)
    const lowest = graph.nodes.reduce((max, node) => Math.max(max, node.position.y), -Infinity)
    const at = anchor ? { x: anchor.position.x + 280, y: anchor.position.y } : { x: Math.min(0, ...graph.nodes.map((node) => node.position.x)), y: Number.isFinite(lowest) ? lowest + 130 : 0 }
    while (graph.nodes.some((node) => Math.abs(node.position.x - at.x) < 220 && Math.abs(node.position.y - at.y) < 100)) at.y += 110
    return at
  }

  function addNode(kind: NodeKind, position?: { x: number; y: number }) {
    if (running) return
    const node = createNode(kind, position ?? freeSpot())
    updateGraph((current) => ({ ...current, nodes: [...current.nodes, node] }))
    setSelectedId(node.id)
    if (!position) window.setTimeout(() => flow.fitView({ padding: 0.08, maxZoom: 1 }), 0)
  }

  function removeNode(id: string) {
    updateGraph((current) => ({ ...current, nodes: current.nodes.filter((node) => node.id !== id), edges: current.edges.filter((edge) => edge.source !== id && edge.target !== id) }))
    setFiles((current) => { const next = { ...current }; delete next[id]; return next })
    setSelectedId((current) => current === id ? null : current)
  }

  function setOptions(id: string, patch: Record<string, unknown>) {
    updateGraph((current) => ({ ...current, nodes: current.nodes.map((node) => node.id === id ? { ...node, options: { ...node.options, ...patch } } : node) }))
  }

  async function addFiles(node: WorkflowNode, list: FileList) {
    const incoming = Array.from(list)
    if (!incoming.length || running || reading) return
    edited()
    const existing = files[node.id] ?? []
    if (node.kind === "input-images") {
      try {
        validateImageSources([...existing, ...incoming].map((file, index) => ({ id: String(index), file })))
        setFiles((current) => ({ ...current, [node.id]: [...existing, ...incoming] }))
      } catch (caught) { setError(documentError(caught).message) }
      return
    }
    const sources = incoming.map((file) => ({ id: crypto.randomUUID(), file }))
    try { validatePdfSources([...existing.map((file, index) => ({ id: `e${index}`, file })), ...sources]) } catch (caught) { return setError(documentError(caught).message) }
    setReading(true)
    try {
      // Locked PDFs are unlocked here, asking for a password only when one is needed.
      const worker = client()
      const outcome = await inspectAndUnlock((job) => worker.run(job), sources, askPassword)
      setFiles((current) => ({ ...current, [node.id]: [...(current[node.id] ?? []), ...outcome.ready.map((item) => item.file)] }))
      const notes = [
        outcome.unlocked.length ? `Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}.` : "",
        outcome.skipped.length ? `Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password).` : "",
      ].filter(Boolean)
      if (notes.length) setNotice(notes.join(" "))
      if (outcome.failed.length) setError(outcome.failed.map((item) => item.error.message).join(" "))
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setReading(false)
    }
  }

  async function deliver(output: WorkflowOutput) {
    if (output.files.length === 1) return downloadPdfArtifact(output.files[0], output.files[0].name.toLowerCase().endsWith(".pdf") ? `${output.fileName}.pdf` : output.files[0].name)
    // ZIP packaging reuses the shared worker job, which keeps same-named files apart.
    const result = await client().run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.zip", mode: "originals", sources: output.files.map((file) => ({ id: crypto.randomUUID(), file })) })
    if ("artifact" in result) downloadPdfArtifact(result.artifact.blob, `${output.fileName}.zip`)
  }

  async function run() {
    if (running || reading) return
    setShowProblems(true)
    if (problems.length) return setError(problems[0].message)
    edited()
    setRunning(true)
    cancelledRef.current = false
    const worker = client()
    try {
      const results = await runWorkflow(graph, files, (job) => worker.run(job),
        (update) => setStatuses((current) => ({ ...current, [update.nodeId]: { status: update.status, detail: update.detail, error: update.error?.message } })),
        () => cancelledRef.current)
      setOutputs(results)
      for (const output of results) await deliver(output)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setRunning(false)
    }
  }

  function cancel() {
    cancelledRef.current = true
    clientRef.current?.cancel()
  }

  // Saved graphs plus list recipes from the earlier builder, which are converted, never rewritten.
  const saved = React.useMemo(() => {
    void savedVersion
    if (typeof window === "undefined") return []
    let graphs: Array<WorkflowGraph & { droppedNodes: number }> = []
    try { graphs = (JSON.parse(readStore(STORAGE_KEY) ?? "[]") as unknown[]).map(parseGraph).filter((item): item is WorkflowGraph & { droppedNodes: number } => Boolean(item)) } catch { /* unreadable store */ }
    const ids = new Set(graphs.map((item) => item.id))
    const legacy = parseRecipes(readStore(LEGACY_KEY)).filter((recipe) => !ids.has(recipe.id)).map((recipe) => ({ ...fromListRecipe(recipe), droppedNodes: recipe.droppedSteps, legacy: true }))
    return [...graphs.map((item) => ({ ...item, legacy: false })), ...legacy]
  }, [savedVersion])

  function save() {
    if (!graph.name.trim()) return setError("Give the workflow a name before saving.")
    try {
      const stored = (JSON.parse(readStore(STORAGE_KEY) ?? "[]") as unknown[]).filter((item) => !(item && typeof item === "object" && (item as { id?: unknown }).id === graph.id))
      if (stored.length >= 30) return setError("You can keep up to 30 workflows. Delete one first.")
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([forStorage({ ...graph, savedAt: new Date().toISOString() }), ...stored]))
      setSavedVersion((value) => value + 1)
      setError(null)
      setNotice(`Saved “${graph.name.trim()}” on this device. Passwords are never saved.`)
    } catch {
      setError("This browser couldn’t save the workflow.")
    }
  }

  function load(item: WorkflowGraph & { droppedNodes: number }) {
    if (running) return
    const { droppedNodes, ...loaded } = item
    setGraph({ ...loaded, nodes: loaded.nodes, edges: loaded.edges })
    setFiles({})
    setSelectedId(null)
    setShowProblems(false)
    edited()
    setLoadOpen(false)
    setNotice(droppedNodes ? `Loaded “${loaded.name}”. ${droppedNodes} unsupported step${droppedNodes === 1 ? " was" : "s were"} left out.` : `Loaded “${loaded.name}”.`)
    window.setTimeout(() => flow.fitView({ padding: 0.08, maxZoom: 1 }), 0)
  }

  function remove(id: string) {
    try {
      const stored = (JSON.parse(readStore(STORAGE_KEY) ?? "[]") as unknown[]).filter((item) => !(item && typeof item === "object" && (item as { id?: unknown }).id === id))
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      setSavedVersion((value) => value + 1)
    } catch { /* storage unavailable */ }
  }

  function exportGraph() {
    const blob = new Blob([JSON.stringify(forStorage(graph), null, 2)], { type: "application/json" })
    downloadPdfArtifact(blob, `${slug(graph.name)}.workflow.json`)
  }

  async function importGraph(list: FileList | null) {
    const file = list?.[0]
    if (!file) return
    try {
      const parsed = parseGraph(JSON.parse(await file.text()))
      if (!parsed) return setError("That file isn’t a Hell Yeah PDF workflow.")
      load({ ...parsed, id: crypto.randomUUID() })
    } catch {
      setError("That file isn’t a Hell Yeah PDF workflow.")
    }
  }

  const palette = NODE_KINDS.filter((kind) => {
    const spec = NODE_SPECS[kind]
    return !search.trim() || `${spec.label} ${spec.description} ${spec.category}`.toLowerCase().includes(search.trim().toLowerCase())
  })
  const doneCount = Object.values(statuses).filter((item) => item.status === "completed").length

  return (
    <>
      {passwordDialog}
      <header className={workspaceHeader}>
        {title}
        <span className="mx-1 hidden h-4 w-px bg-border/80 sm:block" aria-hidden="true" />
        <input aria-label="Workflow name" value={graph.name} maxLength={60} disabled={running} onChange={(event) => { const name = event.target.value; setGraph((current) => ({ ...current, name })) }} className="h-8 min-w-32 flex-1 rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold outline-none hover:border-border/70 focus:border-border" />
        <span className="hidden text-[10px] text-muted-foreground xl:inline" role="status">{running ? `Running… ${doneCount}/${graph.nodes.length}` : `${graph.nodes.length} nodes · ${graph.edges.length} connections`}</span>
        {running
          ? <ToolbarButton icon={Square} label="Cancel" onClick={cancel} />
          : <ToolbarButton icon={Play} label="Run" primary disabled={reading} onClick={() => void run()} />}
        <ToolbarButton icon={Save} label="Save" disabled={running} onClick={save} />
        <div className="relative">
          <ToolbarButton icon={FolderOpen} label="Load" disabled={running} onClick={() => setLoadOpen((open) => !open)} />
          {loadOpen && (
            <div className="absolute right-0 z-20 mt-1 w-72 rounded-xl border border-border bg-popover p-2 shadow-xl" role="menu" aria-label="Saved workflows">
              {saved.length ? saved.map((item) => (
                <div key={item.id} className="flex items-center gap-1 rounded-lg hover:bg-accent">
                  <button type="button" role="menuitem" onClick={() => load(item)} className="min-w-0 flex-1 px-2 py-1.5 text-left">
                    <span className="block truncate text-xs font-medium">{item.name}</span>
                    <span className="block text-[10px] text-muted-foreground">{item.nodes.length} nodes{item.legacy ? " · from the earlier list builder" : ""}</span>
                  </button>
                  {!item.legacy && <button type="button" aria-label={`Delete ${item.name}`} onClick={() => remove(item.id)} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:text-destructive"><Trash2 className="size-3.5" aria-hidden="true" /></button>}
                </div>
              )) : <p className="px-2 py-3 text-xs text-muted-foreground">No saved workflows yet.</p>}
            </div>
          )}
        </div>
        <ToolbarButton icon={FileDown} label="Export" disabled={running} onClick={exportGraph} />
        <ToolbarButton icon={FileUp} label="Import" disabled={running} onClick={() => importRef.current?.click()} />
        <input ref={importRef} type="file" accept="application/json,.json" className="sr-only" onChange={(event) => { void importGraph(event.target.files); event.target.value = "" }} />
        <ToolbarButton icon={Plus} label="New" disabled={running} onClick={() => { setGraph(starterGraph()); setFiles({}); setSelectedId(null); setShowProblems(false); edited(); window.setTimeout(() => flow.fitView({ padding: 0.08, maxZoom: 1 }), 0) }} />
      </header>

      <div className="grid lg:h-[calc(100svh-8.25rem)] lg:grid-cols-[240px_minmax(0,1fr)_320px]">
        <aside className={`flex min-h-0 flex-col border-b p-3 lg:border-r lg:border-b-0 ${paneBorder}`} aria-label="Step library">
          <label className="flex h-9 items-center gap-2 rounded-xl border border-border bg-background/40 px-2.5">
            <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search steps" aria-label="Search steps" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
          </label>
          <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto">
            {CATEGORIES.map((category) => {
              const kinds = palette.filter((kind) => NODE_SPECS[kind].category === category)
              if (!kinds.length) return null
              return (
                <div key={category}>
                  <p className="px-1 text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{category}</p>
                  {kinds.map((kind) => (
                    <button key={kind} type="button" draggable disabled={running}
                      onDragStart={(event) => { event.dataTransfer.setData("application/x-hyp-node", kind); event.dataTransfer.effectAllowed = "move" }}
                      onClick={() => addNode(kind)}
                      aria-label={`Add ${NODE_SPECS[kind].label}`}
                      className="mt-1 flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent disabled:opacity-40">
                      <span className={`mt-1 size-2 shrink-0 rounded-full ${categoryColor[category]}`} aria-hidden="true" />
                      <span><span className="block text-xs font-medium">{NODE_SPECS[kind].label}</span><span className="block text-[10px] leading-4 text-muted-foreground">{NODE_SPECS[kind].description}</span></span>
                    </button>
                  ))}
                </div>
              )
            })}
          </div>
          <p className="mt-2 border-t border-border pt-2 text-[10px] leading-4 text-muted-foreground">Drag or click to add. Connect a node’s right dot to the next node’s left dot. Select a connection or node and press Delete to remove it.</p>
        </aside>

        <div ref={wrapperRef} className="relative h-[60svh] min-h-[420px] overflow-hidden bg-background lg:h-auto" data-testid="workflow-canvas"
          onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move" }}
          onDrop={(event) => {
            event.preventDefault()
            const kind = event.dataTransfer.getData("application/x-hyp-node") as NodeKind
            if (NODE_KINDS.includes(kind)) addNode(kind, flow.screenToFlowPosition({ x: event.clientX - 100, y: event.clientY - 30 }))
          }}>
          <ReactFlow<CardNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={(connection) => canConnect(graph, connection.source, connection.target)}
            onPaneClick={() => setSelectedId(null)}
            nodesDraggable={!running}
            nodesConnectable={!running}
            deleteKeyCode={running ? null : ["Backspace", "Delete"]}
            colorMode={dark ? "dark" : "light"}
            fitView
            fitViewOptions={{ padding: 0.08, maxZoom: 1 }}
            proOptions={{ hideAttribution: false }}
          >
            {(error || notice) && (
              <Panel position="top-center" className="!m-3 max-w-[min(560px,calc(100%-24px))]">
                <p className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-4 shadow-sm backdrop-blur ${error ? "border-destructive/25 bg-background/95 text-destructive" : "border-primary/20 bg-background/95 text-muted-foreground"}`} role={error ? "alert" : "status"}>
                  <span className="min-w-0 flex-1">{error ?? notice}</span>
                  <button type="button" aria-label="Dismiss message" onClick={() => { setError(null); setNotice(null) }} className="shrink-0 opacity-60 hover:opacity-100"><X className="size-3.5" aria-hidden="true" /></button>
                </p>
              </Panel>
            )}
            <Background gap={20} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={dark ? "#52525b" : "#a1a1aa"} nodeBorderRadius={6} />
          </ReactFlow>
        </div>

        <aside className={`min-h-0 overflow-y-auto border-t p-4 lg:border-t-0 lg:border-l ${paneBorder}`} aria-label="Node settings">
          {selected ? (
            <NodeSettings
              node={selected} files={files[selected.id] ?? []} disabled={running} reading={reading}
              status={statuses[selected.id]} problem={problemByNode.get(selected.id)}
              output={outputs.find((output) => output.nodeId === selected.id)}
              onOptions={(patch) => setOptions(selected.id, patch)}
              onAddFiles={(list) => void addFiles(selected, list)}
              onRemoveFile={(index) => { setFiles((current) => ({ ...current, [selected.id]: (current[selected.id] ?? []).filter((_, other) => other !== index) })); edited() }}
              onDownload={(output) => void deliver(output)}
              onRemove={() => removeNode(selected.id)}
            />
          ) : (
            <Overview problems={showProblems ? problems : []} outputs={outputs} onDownload={(output) => void deliver(output)} statuses={statuses} graph={graph} />
          )}
        </aside>
      </div>
    </>
  )
}

function ToolbarButton({ icon: Icon, label, onClick, disabled = false, primary = false }: { icon: typeof Play; label: string; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold disabled:opacity-40 ${primary ? "bg-primary text-primary-foreground hover:opacity-90" : "border border-border/80 hover:bg-accent dark:border-white/10"}`}>
      <Icon className="size-3.5" aria-hidden="true" /> {label}
    </button>
  )
}

function Overview({ problems, outputs, onDownload, statuses, graph }: { problems: GraphProblem[]; outputs: WorkflowOutput[]; onDownload: (output: WorkflowOutput) => void; statuses: Record<string, { status: NodeStatus; error?: string }>; graph: WorkflowGraph }) {
  const failures = graph.nodes.filter((node) => statuses[node.id]?.status === "failed")
  return (
    <div className="space-y-4 text-xs">
      <div>
        <h2 className="text-sm font-semibold">Workflow</h2>
        <p className="mt-1 leading-5 text-muted-foreground">Select a node to change its settings or add files. Run processes everything on this device.</p>
      </div>
      {problems.length > 0 && (
        <ul className="space-y-1.5" aria-label="Problems to fix before running">
          {problems.map((problem, index) => <li key={index} className="flex gap-1.5 text-[11px] leading-4 text-amber-700 dark:text-amber-300"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{problem.message}</li>)}
        </ul>
      )}
      {failures.map((node) => <p key={node.id} className="text-[11px] leading-4 text-amber-700 dark:text-amber-300">{NODE_SPECS[node.kind].label} failed — {statuses[node.id]?.error}</p>)}
      {outputs.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3" role="status">
          <p className="font-medium">Results</p>
          {outputs.map((output) => (
            <button key={output.nodeId} type="button" onClick={() => onDownload(output)} className="flex w-full items-center gap-2 rounded-xl border border-border bg-background/40 px-3 py-2 text-left hover:bg-accent">
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Download {output.fileName}.{output.files.length === 1 ? "pdf" : "zip"}</span>
              <span className="text-[10px] text-muted-foreground">{output.files.length} file{output.files.length === 1 ? "" : "s"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function NodeSettings({ node, files, disabled, reading, status, problem, output, onOptions, onAddFiles, onRemoveFile, onDownload, onRemove }: {
  node: WorkflowNode; files: File[]; disabled: boolean; reading: boolean
  status?: { status: NodeStatus; detail?: string; error?: string }; problem?: string; output?: WorkflowOutput
  onOptions: (patch: Record<string, unknown>) => void; onAddFiles: (list: FileList) => void; onRemoveFile: (index: number) => void
  onDownload: (output: WorkflowOutput) => void; onRemove: () => void
}) {
  const spec = NODE_SPECS[node.kind]
  const o = node.options
  const inputRef = React.useRef<HTMLInputElement>(null)
  const seg = (label: string, key: string, options: Array<[unknown, string]>) => (
    <fieldset disabled={disabled}>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {options.map(([value, text]) => <button key={String(value)} type="button" aria-pressed={o[key] === value} onClick={() => onOptions({ [key]: value })} className={`h-8 rounded-lg border px-2.5 text-[11px] font-medium ${o[key] === value ? "border-primary/40 bg-primary/10" : "border-border text-muted-foreground hover:text-foreground"}`}>{text}</button>)}
      </div>
    </fieldset>
  )
  const text = (label: string, key: string, placeholder = "", type = "text") => (
    <label className="block">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <input type={type} value={String(o[key] ?? "")} placeholder={placeholder} disabled={disabled} autoComplete={type === "password" ? "new-password" : undefined}
        onChange={(event) => onOptions({ [key]: type === "number" ? Math.max(0, Math.min(50, Number(event.target.value) || 0)) : event.target.value })}
        className="mt-1.5 h-9 w-full rounded-xl border border-border bg-background/30 px-3 text-xs outline-none focus:border-primary" />
    </label>
  )
  const check = (label: string, key: string) => (
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(o[key])} disabled={disabled} onChange={(event) => onOptions({ [key]: event.target.checked })} className="size-4" />{label}</label>
  )

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <span className={`mt-1.5 size-2 shrink-0 rounded-full ${categoryColor[spec.category]}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{spec.label}</h2>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{spec.description}</p>
        </div>
        <button type="button" aria-label={`Remove ${spec.label}`} disabled={disabled} onClick={onRemove} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:text-destructive disabled:opacity-30"><X className="size-4" aria-hidden="true" /></button>
      </div>

      {(node.kind === "input-pdf" || node.kind === "input-images") && (
        <div className="space-y-2">
          <input ref={inputRef} type="file" multiple className="sr-only" aria-label={node.kind === "input-pdf" ? "Add PDFs" : "Add images"}
            accept={node.kind === "input-pdf" ? "application/pdf,.pdf" : "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.heic,.heif"}
            onChange={(event) => { if (event.target.files) onAddFiles(event.target.files); event.target.value = "" }} />
          <button type="button" disabled={disabled || reading} onClick={() => inputRef.current?.click()} className="flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-xs font-medium hover:bg-accent disabled:opacity-40">
            {reading ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : node.kind === "input-pdf" ? <Upload className="size-3.5" aria-hidden="true" /> : <ImagePlus className="size-3.5" aria-hidden="true" />}
            {reading ? "Reading…" : node.kind === "input-pdf" ? "Add PDFs" : "Add images"}
          </button>
          <ol className="space-y-1">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-lg bg-background/40 px-2 py-1 text-[11px]">
                <span className="min-w-0 flex-1 truncate">{index + 1}. {file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} disabled={disabled} onClick={() => onRemoveFile(index)} className="text-muted-foreground hover:text-destructive"><X className="size-3" aria-hidden="true" /></button>
              </li>
            ))}
          </ol>
          <p className="text-[10px] leading-4 text-muted-foreground">Files are chosen each run and never saved with the workflow.</p>
        </div>
      )}
      {node.kind === "input-images" && <>{seg("Page size", "pageSize", [["a4", "A4"], ["letter", "Letter"], ["image", "Fit image"]])}{seg("Margin", "margin", [["none", "None"], ["small", "Small"], ["large", "Large"]])}</>}
      {node.kind === "rotate" && seg("Clockwise", "rotation", [[90, "90°"], [180, "180°"], [270, "270°"]])}
      {node.kind === "organize" && text("Page order", "order", "3, 1-2")}
      {node.kind === "flip" && seg("Direction", "direction", [["horizontal", "Horizontal"], ["vertical", "Vertical"]])}
      {node.kind === "crop" && <>{text("Trim each edge (mm)", "marginMm", "0", "number")}{seg("Page size", "pageSize", [["original", "Keep"], ["a4", "A4"], ["letter", "Letter"]])}</>}
      {node.kind === "pages-per-sheet" && <>{seg("Per sheet", "perSheet", [[2, "2"], [4, "4"], [6, "6"], [9, "9"], [16, "16"]])}{seg("Paper", "sheet", [["a4", "A4"], ["letter", "Letter"]])}</>}
      {node.kind === "booklet" && <>{seg("Paper", "sheet", [["a4", "A4"], ["letter", "Letter"]])}{seg("Binding", "binding", [["left", "Left"], ["right", "Right"]])}</>}
      {node.kind === "blank-pages" && <>{seg("Where", "where", [["start", "Start"], ["end", "End"], ["every", "Every few"]])}{o.where === "every" && text("Every how many pages", "every", "2", "number")}</>}
      {node.kind === "split-halves" && seg("Cut", "cut", [["vertical", "Left | right"], ["horizontal", "Top / bottom"]])}
      {node.kind === "split" && <>{seg("Split", "mode", [["every", "Every page"], ["ranges", "Ranges"]])}{o.mode === "ranges" && text("Ranges", "ranges", "1-3, 4-6")}</>}
      {node.kind === "delete-pages" && text("Pages to remove", "pages", "2, 4-6")}
      {node.kind === "watermark" && <>{text("Text", "text", "CONFIDENTIAL")}{seg("Layout", "layout", [["center", "Centred"], ["tile", "Tiled"]])}{seg("Strength", "opacity", [[0.1, "Faint"], [0.2, "Light"], [0.4, "Strong"]])}</>}
      {node.kind === "page-numbers" && <>{seg("Format", "format", [["{n}", "1"], ["{n} / {total}", "1 / N"], ["Page {n} of {total}", "Page 1 of N"]])}{seg("Position", "position", [["bottom-center", "Bottom"], ["bottom-right", "Bottom right"], ["top-right", "Top right"]])}</>}
      {node.kind === "remove-annotations" && check("Keep links", "keepLinks")}
      {node.kind === "compress" && seg("Level", "level", [["lossless", "Lossless"], ["balanced", "Balanced"], ["strong", "Strong"]])}
      {node.kind === "protect" && (
        <>
          {text("Password to open", "password", "", "password")}
          {check("Allow printing", "allowPrinting")}{check("Allow copying text", "allowCopying")}{check("Allow editing", "allowEditing")}
          {(!o.allowPrinting || !o.allowCopying || !o.allowEditing) && text("Owner password (to change limits)", "ownerPassword", "", "password")}
          <p className="text-[10px] leading-4 text-muted-foreground">Passwords stay in this tab and are blanked when you save or export the workflow.</p>
        </>
      )}
      {node.kind === "output" && text("File name", "fileName", "output")}

      {problem && <p className="flex gap-1.5 text-[11px] leading-4 text-amber-700 dark:text-amber-300"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{problem}</p>}
      {status && <p className="text-[11px] text-muted-foreground" role="status">{statusLabel[status.status]}{status.detail ? ` · ${status.detail}` : ""}{status.error ? ` — ${status.error}` : ""}</p>}
      {output && (
        <button type="button" onClick={() => onDownload(output)} className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-primary text-xs font-semibold text-primary-foreground">
          <Download className="size-3.5" aria-hidden="true" /> Download {output.files.length === 1 ? "PDF" : `${output.files.length} files (ZIP)`}
        </button>
      )}
    </div>
  )
}

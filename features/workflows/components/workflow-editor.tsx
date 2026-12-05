"use client"

import "@xyflow/react/dist/style.css"

import * as React from "react"
import Link from "next/link"
import {
  Background, Controls, MiniMap, Panel, ReactFlow, ReactFlowProvider, useConnection, useNodesInitialized, useReactFlow,
  type Connection as FlowConnection, type Edge, type EdgeChange, type FinalConnectionState, type NodeChange,
} from "@xyflow/react"
import {
  Ellipsis, FileDown, FilePlus2, FolderOpen, LayoutGrid, PanelRight, Play, Plus, Redo2, Save, Square, Undo2, Workflow, X,
} from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { BarDivider, barButton, EditorFrame, EditorTopBar } from "@/components/studio-editor/kit"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ActionButton } from "@/components/ui/action-button"
import { acceptSources, documentError, validateImageSources, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { BUILDER_INTENT_EVENT, NODE_CATALOG, isNodeKind, type NodeCategoryId, type NodeKind } from "@/lib/workflow/catalog"
import { readStore, WORKFLOW_KEYS, writeStore } from "@/lib/workflow/library"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import type { BrowserExecutors } from "../lib/executors"
import {
  blockingProblems, canConnect, createNode, edgeId, emptyGraph, filesFromFolder, graphProblems, starterGraph,
  type WorkflowEdge, type WorkflowGraph, type WorkflowNode,
} from "../model/graph"
import { fitZoom, NODE_WIDTH, planGrid, viewOf, type Viewport } from "../model/layout"
import { nodeName, withOption } from "../model/nodes"
import { packOutput, runWorkflow, type NodeUpdate, type WorkflowOutput } from "../model/run"
import { exportJson, forStorage, importJson, loadSaved, parseGraph, templateGraph, upsertSaved } from "../model/storage"
import { NodeInspector, WorkflowOverview, type RunState } from "./inspector"
import { nodeTypes, type CardNode } from "./node-card"
import { NODE_DRAG_TYPE, NodePalette } from "./palette"

type FileMap = Record<string, File[]>
type StatusMap = Record<string, RunState>
type Snapshot = Pick<WorkflowGraph, "nodes" | "edges">
type Message = { tone: "info" | "error"; text: string }

// Node names are 13px; the canvas never opens smaller than this, so they are at least 11px on screen.
const READABLE_ZOOM = 11 / 13
// A node's height before the canvas has measured it.
const NODE_HEIGHT = 100
const HISTORY_LIMIT = 100
/** Shown on a new, empty canvas; it goes away once the first node is added. */
const BLANK_NOTE = "A blank workflow. Add an input, the steps you want, and a Download."

// The open workflow stays in memory while moving between tools, and as a draft (passwords blanked) for reloads.
// Its files, results and run state are kept like any other tool's (useToolMemory).
const session: { graph: WorkflowGraph | null } = { graph: null }
// A run left behind by navigating away was cancelled with its workers, so it isn't shown as still running.
const settled = (statuses: StatusMap): StatusMap => Object.fromEntries(Object.entries(statuses)
  .map(([id, item]) => [id, item.status === "running" || item.status === "waiting" ? { status: "cancelled" as const } : item]))

const isEditable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
/** Whether a panel is currently shown over the canvas (a sheet on small screens) rather than beside it. */
const isSheet = (element: HTMLElement) => getComputedStyle(element).position === "absolute"
const slug = (value: string) => value.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase() || "workflow"

function subscribeToTheme(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}
const isDark = () => document.documentElement.classList.contains("dark")

const inputAccept: Partial<Record<NodeKind, string>> = {
  "input-pdf": "application/pdf,.pdf",
  "input-images": "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif",
}
const inputLabel = (kind: NodeKind | undefined) => kind === "input-pdf" ? "Add PDFs" : kind === "input-images" ? "Add images" : "Add files"

export function WorkflowEditor() {
  return <ReactFlowProvider><Editor /></ReactFlowProvider>
}

function Editor() {
  const flow = useReactFlow<CardNode, Edge>()
  const dark = React.useSyncExternalStore(subscribeToTheme, isDark, () => false)
  // Whether this tab already had the workflow in memory; if not, the saved draft is restored after mounting.
  const [fromMemory] = React.useState(() => session.graph !== null)
  const restored = React.useRef(fromMemory)
  const [graph, setGraphState] = React.useState<WorkflowGraph>(() => session.graph ?? starterGraph())
  const graphRef = React.useRef(graph)
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [selectedEdges, setSelectedEdges] = React.useState<ReadonlySet<string>>(new Set())
  const [measured, setMeasured] = React.useState<Record<string, { width: number; height: number }>>({})
  const [files, setFiles] = useToolMemory<FileMap>("workflow-builder:files", {})
  const [statuses, setStatuses] = useToolMemory<StatusMap>("workflow-builder:statuses", {}, { keep: settled })
  const [outputs, setOutputs] = useToolMemory<WorkflowOutput[]>("workflow-builder:outputs", [])
  const [running, setRunning] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const [showProblems, setShowProblems] = React.useState(false)
  const [message, setMessage] = React.useState<Message | null>(null)
  // The blank-canvas tip is done once there's something on the canvas.
  if (message?.text === BLANK_NOTE && graph.nodes.length > 0) setMessage(null)
  const [hint, setHint] = React.useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = React.useState(false)
  const [panelOpen, setPanelOpen] = React.useState(false)
  const [focusCategory, setFocusCategory] = React.useState<NodeCategoryId | null>(null)
  const history = React.useRef<{ past: Snapshot[]; future: Snapshot[]; tag: string | null; at: number }>({ past: [], future: [], tag: null, at: 0 })
  const [steps, setSteps] = React.useState({ undo: 0, redo: 0 })
  const syncSteps = React.useCallback(() => setSteps({ undo: history.current.past.length, redo: history.current.future.length }), [])
  const executors = React.useRef<BrowserExecutors | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const folderInput = React.useRef<HTMLInputElement>(null)
  const importInput = React.useRef<HTMLInputElement>(null)
  const pickTarget = React.useRef<string | null>(null)
  const hintTimer = React.useRef<number | undefined>(undefined)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()
  const editorRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLDivElement>(null)
  const paletteRef = React.useRef<HTMLElement>(null)
  const panelRef = React.useRef<HTMLElement>(null)
  const nodesToggle = React.useRef<HTMLButtonElement>(null)
  const detailsToggle = React.useRef<HTMLButtonElement>(null)

  // A fresh workflow (the starter, a template, a new one) is laid out to suit the canvas until it is edited.
  const autoLayout = React.useRef(!fromMemory)
  // Until the user pans or zooms, the view follows the canvas size (a window resize, the sidebar toggled).
  const userMoved = React.useRef(false)

  const enginesLoad = React.useRef<Promise<BrowserExecutors> | null>(null)
  // The PDF and image engines (pdf.js, its worker, pdf-lib) load on first use, not with the canvas.
  const engines = () => (enginesLoad.current ??= import("../lib/executors").then(({ browserExecutors }) => (executors.current = browserExecutors())))
  React.useEffect(() => () => { abortRef.current?.abort(); executors.current?.dispose() }, [])

  /* ------------------------------------------------------------ graph edits */

  const setGraph = React.useCallback((next: WorkflowGraph) => {
    graphRef.current = next
    setGraphState(next)
  }, [])

  const clearRun = React.useCallback(() => {
    setStatuses({})
    setOutputs([])
  }, [setStatuses, setOutputs])

  /** Applies a change that undo can take back. Changes with the same tag in quick succession are one step. */
  const commit = React.useCallback((change: (current: WorkflowGraph) => WorkflowGraph, tag: string | null = null, keepRun = false) => {
    const current = graphRef.current
    const next = change(current)
    const log = history.current
    const now = Date.now()
    if (!(tag && log.tag === tag && now - log.at < 1000)) {
      log.past = [...log.past, { nodes: current.nodes, edges: current.edges }].slice(-HISTORY_LIMIT)
    }
    log.future = []
    autoLayout.current = false
    log.tag = tag
    log.at = now
    setGraph(next)
    syncSteps()
    if (!keepRun) clearRun()
  }, [setGraph, clearRun, syncSteps])

  function travel(direction: "undo" | "redo") {
    if (running) return
    const log = history.current
    const from = direction === "undo" ? log.past : log.future
    const snapshot = from.at(-1)
    if (!snapshot) return
    const current = graphRef.current
    if (direction === "undo") { log.past = log.past.slice(0, -1); log.future = [...log.future, { nodes: current.nodes, edges: current.edges }] }
    else { log.future = log.future.slice(0, -1); log.past = [...log.past, { nodes: current.nodes, edges: current.edges }] }
    log.tag = null
    setGraph({ ...current, ...snapshot })
    const ids = new Set(snapshot.nodes.map((node) => node.id))
    setSelected((value) => new Set([...value].filter((id) => ids.has(id))))
    setSelectedEdges(new Set())
    syncSteps()
    clearRun()
  }

  /**
   * The settings float over the canvas (a card on the right, a sheet on a phone): the view that moves the node
   * they are for out from under them, as long as that doesn't push it off the other side. Else `view` itself.
   */
  const reveal = React.useCallback((id: string, view: Viewport): Viewport => {
    const node = flow.getInternalNode(id)
    const panel = panelRef.current?.getBoundingClientRect()
    const area = canvasRef.current?.getBoundingClientRect()
    if (!node || !panel?.width || !area) return view
    const { x, y } = node.internals.positionAbsolute
    const left = view.x + x * view.zoom
    const top = view.y + y * view.zoom
    const right = left + (node.measured.width ?? NODE_WIDTH) * view.zoom
    const bottom = top + (node.measured.height ?? NODE_HEIGHT) * view.zoom
    const cover = { left: panel.left - area.left, top: panel.top - area.top, right: panel.right - area.left, bottom: panel.bottom - area.top }
    if (right <= cover.left || left >= cover.right || bottom <= cover.top || top >= cover.bottom) return view
    if (panel.width >= area.width - 1) {
      const shift = bottom - cover.top + 16
      return top - shift < 8 ? view : { ...view, y: view.y - shift }
    }
    const shift = right - cover.left + 16
    return left - shift < 8 ? view : { ...view, x: view.x - shift }
  }, [flow])

  /**
   * Shows the workflow: all of it when it fits with node names at 11px or more (beside the settings card when
   * there's room). A fresh one is first laid out in the grid that fits best (a row, rows of two, a column). One
   * that can't fit opens readable at its start, or around `focus`, to pan from.
   */
  const frame = React.useCallback((focus?: string) => {
    const canvas = canvasRef.current
    const current = graphRef.current
    if (!canvas || !current.nodes.length || !canvas.clientWidth || !canvas.clientHeight) return
    const full = { width: canvas.clientWidth, height: canvas.clientHeight }
    if (autoLayout.current) {
      const heights = Object.fromEntries(current.nodes.map((node) => [node.id, flow.getInternalNode(node.id)?.measured.height ?? NODE_HEIGHT]))
      const plan = planGrid(current, heights, full, READABLE_ZOOM)!
      if (current.nodes.some((node) => node.position.x !== plan.positions[node.id].x || node.position.y !== plan.positions[node.id].y)) {
        setGraph({ ...current, nodes: current.nodes.map((node) => ({ ...node, position: plan.positions[node.id] })) })
      }
      return void flow.setViewport(viewOf(plan.box, full, plan.fits ? plan.zoom : READABLE_ZOOM))
    }
    // The settings card, when open beside the graph rather than as a sheet, takes the right of the canvas.
    const card = panelRef.current?.getBoundingClientRect()
    const area = canvas.getBoundingClientRect()
    const beside = { ...full, width: full.width - (card?.width && card.width < area.width - 1 ? area.right - card.left : 0) }
    const box = flow.getNodesBounds(current.nodes.map((node) => node.id))
    const show = (view: Viewport) => void flow.setViewport(focus ? reveal(focus, view) : view)
    for (const size of [beside, full]) {
      const zoom = fitZoom(box, size)
      if (zoom >= READABLE_ZOOM) return show(viewOf(box, size, zoom))
    }
    const node = focus ? flow.getInternalNode(focus) : undefined
    if (!node) return show(viewOf(box, beside, READABLE_ZOOM))
    const { x, y } = node.internals.positionAbsolute
    const centre = { x: x + (node.measured.width ?? NODE_WIDTH) / 2, y: y + (node.measured.height ?? NODE_HEIGHT) / 2 }
    show({ zoom: READABLE_ZOOM, x: beside.width / 2 - centre.x * READABLE_ZOOM, y: beside.height / 2 - centre.y * READABLE_ZOOM })
  }, [flow, setGraph, reveal])

  // The view is set once the nodes have their sizes: on opening, and after a workflow is replaced or restored.
  const nodesReady = useNodesInitialized()
  const pendingFrame = React.useRef(true)
  const ready = React.useRef(false)
  React.useLayoutEffect(() => {
    ready.current = nodesReady
    if (!nodesReady || !pendingFrame.current) return
    pendingFrame.current = false
    frame()
  }, [nodesReady, graph, frame])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let pending = 0
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(pending)
      pending = window.requestAnimationFrame(() => { if (ready.current && !userMoved.current) frame() })
    })
    observer.observe(canvas)
    return () => { observer.disconnect(); window.cancelAnimationFrame(pending) }
  }, [frame])

  /** Replaces the whole workflow (open, template, import, new): history and files start over. */
  const replaceGraph = React.useCallback((next: WorkflowGraph, note?: string) => {
    abortRef.current?.abort()
    history.current = { past: [], future: [], tag: null, at: 0 }
    syncSteps()
    setGraph(next)
    setFiles({})
    clearRun()
    setSelected(new Set())
    setSelectedEdges(new Set())
    setShowProblems(false)
    setMessage(note ? { tone: "info", text: note } : null)
    autoLayout.current = true
    userMoved.current = false
    pendingFrame.current = true
  }, [setGraph, setFiles, clearRun, syncSteps])

  /* ---------------------------------------------- autosave and links in */

  React.useEffect(() => {
    // After a reload nothing is in memory, so the draft (this browser's storage) comes back once the page is on screen.
    function restoreDraft() {
      try {
        const draft = parseGraph(JSON.parse(readStore(WORKFLOW_KEYS.draft) ?? "null"))
        if (!draft.ok) return
        setGraph(draft.graph)
        autoLayout.current = false
        pendingFrame.current = true
      } catch { /* no draft */ }
    }

    function followLink() {
      const hash = decodeURIComponent(window.location.hash.slice(1))
      if (!hash) return
      window.history.replaceState(window.history.state, "", window.location.pathname)
      const split = hash.indexOf("=")
      const action = split < 0 ? hash : hash.slice(0, split)
      const value = split < 0 ? "" : hash.slice(split + 1)
      if (action === "new") {
        replaceGraph(emptyGraph(), BLANK_NOTE)
        setPaletteOpen(true)
      } else if (action === "template") {
        const next = templateGraph(value)
        if (next) replaceGraph(next, `Started from the “${next.name}” template. Choose files for its input, then Run.`)
      } else if (action === "open") {
        const loaded = loadSaved({ saved: readStore(WORKFLOW_KEYS.saved), listRecipes: readStore(WORKFLOW_KEYS.listRecipes), scanRecipes: readStore(WORKFLOW_KEYS.scanRecipes) }, value)
        if ("error" in loaded) setMessage({ tone: "error", text: loaded.error })
        else replaceGraph(loaded.graph, [`Opened “${loaded.graph.name}”.`, ...loaded.notes].join(" "))
      } else if (action === "nodes") {
        setFocusCategory(value as NodeCategoryId)
        setPaletteOpen(true)
      }
    }
    // Once per visit: the effect runs again when React Flow's helpers change, and must not undo a link followed since.
    if (!restored.current) {
      restored.current = true
      restoreDraft()
    }
    followLink()
    window.addEventListener("hashchange", followLink)
    window.addEventListener(BUILDER_INTENT_EVENT, followLink)
    return () => {
      window.removeEventListener("hashchange", followLink)
      window.removeEventListener(BUILDER_INTENT_EVENT, followLink)
    }
  }, [replaceGraph, setGraph])

  // Declared after the effect above so a reload reads the draft before this writes the starter over it.
  React.useEffect(() => {
    session.graph = graph
    try { window.localStorage.setItem(WORKFLOW_KEYS.draft, JSON.stringify(forStorage(graph))) } catch { /* storage blocked: memory still has it */ }
  }, [graph])

  /* -------------------------------------------------------------- nodes */

  /** Right of the selected node, or below everything, stepping down until nothing overlaps. */
  function freeSpot(anchor?: WorkflowNode) {
    const nodes = graphRef.current.nodes
    const lowest = nodes.reduce((max, node) => Math.max(max, node.position.y), -Infinity)
    const at = anchor ? { x: anchor.position.x + 300, y: anchor.position.y } : { x: nodes.length ? Math.min(...nodes.map((node) => node.position.x)) : 0, y: Number.isFinite(lowest) ? lowest + 160 : 0 }
    while (nodes.some((node) => Math.abs(node.position.x - at.x) < NODE_WIDTH && Math.abs(node.position.y - at.y) < 120)) at.y += 140
    return at
  }

  function addNode(kind: NodeKind, position?: { x: number; y: number }) {
    if (running) return
    const current = graphRef.current
    const anchor = !position && selected.size === 1 ? current.nodes.find((node) => selected.has(node.id)) : undefined
    const node = createNode(kind, position ?? freeSpot(anchor))
    const socket = NODE_CATALOG[kind].inputs[0]
    const link = anchor && socket ? { source: anchor.id, target: node.id, targetHandle: socket.id } : null
    commit((graph) => {
      const withNode = { ...graph, nodes: [...graph.nodes, node] }
      return link && canConnect(withNode, link).ok ? { ...withNode, edges: [...withNode.edges, { id: edgeId(link.source, link.target, link.targetHandle), ...link }] } : withNode
    })
    setSelected(new Set([node.id]))
    setSelectedEdges(new Set())
    closeSheets()
    if (!position) window.setTimeout(() => frame(node.id), 30)
  }

  const removeElements = React.useCallback((nodeIds: string[], edgeIds: string[]) => {
    if (running || (!nodeIds.length && !edgeIds.length)) return
    const nodes = new Set(nodeIds)
    const edges = new Set(edgeIds)
    commit((graph) => ({
      ...graph,
      nodes: graph.nodes.filter((node) => !nodes.has(node.id)),
      edges: graph.edges.filter((edge) => !edges.has(edge.id) && !nodes.has(edge.source) && !nodes.has(edge.target)),
    }))
    if (nodes.size) setFiles((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !nodes.has(id))))
    setSelected((value) => new Set([...value].filter((id) => !nodes.has(id))))
    setSelectedEdges(new Set())
  }, [running, commit, setFiles])

  function duplicate(ids: Iterable<string>) {
    if (running) return
    const chosen = new Set(ids)
    if (!chosen.size) return
    const copies = new Map<string, string>()
    const current = graphRef.current
    const nodes = current.nodes.filter((node) => chosen.has(node.id)).map((node) => {
      const copy = { ...createNode(node.kind, { x: node.position.x + 40, y: node.position.y + 60 }), options: structuredClone(node.options) }
      copies.set(node.id, copy.id)
      return copy
    })
    const edges: WorkflowEdge[] = current.edges.filter((edge) => copies.has(edge.source) && copies.has(edge.target)).map((edge) => {
      const source = copies.get(edge.source)!
      const target = copies.get(edge.target)!
      return { id: edgeId(source, target, edge.targetHandle), source, target, targetHandle: edge.targetHandle }
    })
    commit((graph) => ({ ...graph, nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] }))
    setSelected(new Set(nodes.map((node) => node.id)))
  }

  const setOption = React.useCallback((nodeId: string, key: string, value: unknown) => {
    commit((graph) => ({ ...graph, nodes: graph.nodes.map((node) => node.id === nodeId ? { ...node, options: withOption(node.options, key, value) } : node) }), `${nodeId}:${key}`)
  }, [commit])

  /* -------------------------------------------------------------- files */

  const pickFiles = React.useCallback((nodeId: string) => {
    const node = graphRef.current.nodes.find((item) => item.id === nodeId)
    const input = fileInput.current
    if (!node || !input) return
    pickTarget.current = nodeId
    setSelected(new Set([nodeId]))
    input.accept = inputAccept[node.kind] ?? ""
    input.click()
  }, [])

  const pickFolder = React.useCallback((nodeId: string) => {
    const input = folderInput.current
    if (!input) return
    pickTarget.current = nodeId
    setSelected(new Set([nodeId]))
    input.click()
  }, [])

  async function addFiles(list: FileList, fromFolder = false) {
    const nodeId = pickTarget.current ?? [...selected].find((id) => NODE_CATALOG[graphRef.current.nodes.find((node) => node.id === id)?.kind ?? "output"].inputs.length === 0)
    pickTarget.current = null
    const node = graphRef.current.nodes.find((item) => item.id === nodeId)
    const incoming = fromFolder && node ? filesFromFolder(node.kind, Array.from(list)) : Array.from(list)
    if (fromFolder && node && !incoming.length) {
      setMessage({ tone: "error", text: `That folder has no ${node.kind === "input-pdf" ? "PDFs" : node.kind === "input-images" ? "images" : "files"}.` })
      return
    }
    if (!node || !incoming.length || running || reading) return
    clearRun()
    setMessage(null)
    const existing = files[node.id] ?? []
    const keep = (added: File[]) => setFiles((current) => ({ ...current, [node.id]: [...(current[node.id] ?? []), ...added] }))
    try {
      if (node.kind === "input-images") {
        // A bad image is named and left out; the others are kept.
        const { accepted, rejected } = acceptSources(existing.map((file, index) => ({ id: `kept-${index}`, file })), incoming.map((file, index) => ({ id: String(index), file })), validateImageSources)
        if (rejected) setMessage({ tone: "error", text: rejected })
        return keep(accepted.map((item) => item.file))
      }
      if (node.kind === "input-files") {
        const all = [...existing, ...incoming]
        if (all.length > 100) throw new Error("Choose no more than 100 files.")
        if (all.reduce((sum, file) => sum + file.size, 0) > 500 * 1024 * 1024) throw new Error("Keep the files at or below 500 MB together.")
        return keep(incoming)
      }
      // A bad PDF is named and left out; the others are read.
      const { accepted: sources, rejected } = acceptSources(existing.map((file, index) => ({ id: `kept-${index}`, file })), incoming.map((file) => ({ id: crypto.randomUUID(), file })), validatePdfSources)
      setReading(true)
      // Locked PDFs are unlocked as they're added, asking for a password only when one is needed.
      const client = (await engines()).pdfClient()
      const outcome = await inspectAndUnlock((job) => client.run(job), sources, askPassword)
      keep(outcome.ready.map((item) => item.file))
      const notes = [
        outcome.unlocked.length ? `Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}.` : "",
        outcome.skipped.length ? `Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password).` : "",
      ].filter(Boolean)
      const problems = [rejected, ...outcome.failed.map((item) => item.error.message)].filter(Boolean)
      if (problems.length) setMessage({ tone: "error", text: problems.join(" ") })
      else if (notes.length) setMessage({ tone: "info", text: notes.join(" ") })
    } catch (caught) {
      setMessage({ tone: "error", text: caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message })
    } finally {
      setReading(false)
    }
  }

  /* ---------------------------------------------------------------- run */

  async function deliver(output: WorkflowOutput) {
    const { blob, fileName } = await packOutput(output)
    downloadPdfArtifact(blob, fileName)
  }

  async function run() {
    if (running || reading) return
    setShowProblems(true)
    const current = graphRef.current
    const blocking = blockingProblems(graphProblems(current, files))
    if (blocking.length) {
      setMessage({ tone: "error", text: blocking[0].message })
      return
    }
    clearRun()
    setMessage(null)
    setRunning(true)
    const abort = new AbortController()
    abortRef.current = abort
    let failed = 0
    const onUpdate = (update: NodeUpdate) => {
      if (update.status === "failed") failed += 1
      setStatuses((statuses) => ({ ...statuses, [update.nodeId]: { status: update.status, progress: update.progress, detail: update.detail, error: update.error?.message } }))
    }
    try {
      const results = await runWorkflow(current, files, await engines(), onUpdate, abort.signal)
      if (abort.signal.aborted) {
        setMessage({ tone: "info", text: "Cancelled. Nothing was downloaded." })
        return
      }
      setOutputs(results)
      for (const output of results) await deliver(output)
      setMessage(results.length
        ? { tone: failed ? "error" : "info", text: `${failed ? `${failed} step${failed === 1 ? "" : "s"} failed; the rest finished. ` : "Done. "}${results.length} download${results.length === 1 ? "" : "s"} ready.` }
        : { tone: "error", text: "Nothing finished. Select a failed node to see why." })
      setPaletteOpen(false)
      setPanelOpen(true)
    } catch (caught) {
      setMessage({ tone: "error", text: documentError(caught).message })
    } finally {
      if (abortRef.current === abort) abortRef.current = null
      setRunning(false)
    }
  }

  function cancel() {
    abortRef.current?.abort()
    executors.current?.cancel()
  }

  /* -------------------------------------------------- save, export, import */

  function save() {
    if (running) return
    const result = upsertSaved(readStore(WORKFLOW_KEYS.saved), graphRef.current)
    if ("error" in result) return setMessage({ tone: "error", text: result.error })
    if (!writeStore(WORKFLOW_KEYS.saved, result.raw)) return setMessage({ tone: "error", text: "This browser couldn’t save the workflow. Its storage may be full or turned off." })
    setGraph({ ...graphRef.current, name: result.graph.name, savedAt: result.graph.savedAt })
    setMessage({ tone: "info", text: `Saved “${result.graph.name}” on this device. Passwords are never saved.` })
  }

  function exportGraph() {
    downloadPdfArtifact(new Blob([exportJson(graphRef.current)], { type: "application/json" }), `${slug(graphRef.current.name)}.workflow.json`)
  }

  async function importGraph(list: FileList | null) {
    const file = list?.[0]
    if (!file || running) return
    const result = importJson(await file.text())
    if (!result.ok) return setMessage({ tone: "error", text: `Couldn’t import “${file.name}”. ${result.reason}` })
    replaceGraph(result.graph, [`Imported “${result.graph.name}”.`, ...result.notes].join(" "))
  }

  /* ------------------------------------------------------------- sheets */

  // On small screens the node list and the settings are sheets over the canvas, one at a time. Opening one from
  // its button moves focus into it; closing it while focus is inside hands focus back to that button.
  function toggleSheet(which: "nodes" | "details") {
    const opening = which === "nodes" ? !paletteOpen : !panelOpen
    setPaletteOpen(which === "nodes" && opening)
    setPanelOpen(which === "details" && opening)
    const sheet = which === "nodes" ? paletteRef : panelRef
    if (opening) window.requestAnimationFrame(() => sheet.current?.focus({ preventScroll: true }))
  }

  function closeSheets() {
    const active = document.activeElement
    const back = paletteRef.current?.contains(active) && isSheet(paletteRef.current) ? nodesToggle.current
      : panelRef.current?.contains(active) && isSheet(panelRef.current) ? detailsToggle.current : null
    setPaletteOpen(false)
    setPanelOpen(false)
    if (back?.checkVisibility()) back.focus()
  }

  const revealId = selected.size === 1 ? [...selected][0] : undefined
  React.useEffect(() => {
    if (!revealId) return
    const id = window.requestAnimationFrame(() => {
      const view = flow.getViewport()
      const next = reveal(revealId, view)
      if (next !== view) void flow.setViewport(next, { duration: 160 })
    })
    return () => window.cancelAnimationFrame(id)
  }, [revealId, panelOpen, flow, reveal])

  /* ----------------------------------------------------------- keyboard */

  React.useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (isEditable(event.target) || event.altKey || document.querySelector("[role=dialog][aria-modal=true]")) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (mod && key === "z") { event.preventDefault(); travel(event.shiftKey ? "redo" : "undo") }
      else if (mod && key === "y") { event.preventDefault(); travel("redo") }
      else if (mod && key === "s") { event.preventDefault(); save() }
      else if (mod && key === "enter") { event.preventDefault(); void run() }
      else if (mod && key === "d" && selected.size) { event.preventDefault(); duplicate(selected) }
      else if (mod && key === "a" && !event.shiftKey && (document.activeElement === document.body || document.activeElement?.closest(".react-flow"))) {
        event.preventDefault()
        setSelected(new Set(graphRef.current.nodes.map((node) => node.id)))
      } else if (key === "escape") {
        setSelected(new Set()); setSelectedEdges(new Set()); closeSheets()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  /* ---------------------------------------------------------- the canvas */

  const structural = graphProblems(graph, showProblems ? files : null)
  const problemByNode = new Map<string, { error?: string; warning?: string }>()
  for (const problem of structural) {
    if (!problem.nodeId) continue
    const entry = problemByNode.get(problem.nodeId) ?? {}
    if (problem.severity === "error") entry.error ??= problem.message
    else entry.warning ??= problem.message
    problemByNode.set(problem.nodeId, entry)
  }

  const nodes: CardNode[] = graph.nodes.map((node) => ({
    id: node.id,
    type: "step",
    position: node.position,
    selected: selected.has(node.id),
    measured: measured[node.id],
    data: {
      node,
      files: files[node.id] ?? [],
      status: statuses[node.id]?.status,
      progress: statuses[node.id]?.progress,
      detail: statuses[node.id]?.detail,
      error: statuses[node.id]?.error,
      problem: problemByNode.get(node.id)?.error,
      warning: problemByNode.get(node.id)?.warning,
      disabled: running,
      onOption: setOption,
      onPickFiles: pickFiles,
    },
  }))
  const edges: Edge[] = graph.edges.map((edge) => ({
    id: edge.id, source: edge.source, target: edge.target, sourceHandle: "out", targetHandle: edge.targetHandle,
    selected: selectedEdges.has(edge.id),
    animated: statuses[edge.target]?.status === "running",
    className: statuses[edge.target]?.status === "running" ? "running" : undefined,
    // Quiet grey lines (the sockets show the data type); a selected one is drawn in full, a running one in blue (CSS).
    style: { strokeWidth: selectedEdges.has(edge.id) ? 2.25 : 1.5 },
  }))

  function onNodesChange(changes: NodeChange<CardNode>[]) {
    let nextSelected: Set<string> | null = null
    const moved = new Map<string, { x: number; y: number }>()
    for (const change of changes) {
      if (change.type === "select") {
        nextSelected ??= new Set(selected)
        if (change.selected) nextSelected.add(change.id)
        else nextSelected.delete(change.id)
      } else if (change.type === "position" && change.position && !running) {
        moved.set(change.id, change.position)
      } else if (change.type === "dimensions" && change.dimensions) {
        const { id, dimensions } = change
        setMeasured((current) => current[id]?.width === dimensions.width && current[id]?.height === dimensions.height ? current : { ...current, [id]: dimensions })
      }
    }
    if (nextSelected) setSelected(nextSelected)
    if (moved.size) {
      const next = { ...graphRef.current, nodes: graphRef.current.nodes.map((node) => moved.has(node.id) ? { ...node, position: moved.get(node.id)! } : node) }
      setGraph(next)
    }
  }

  function onEdgesChange(changes: EdgeChange[]) {
    let next: Set<string> | null = null
    for (const change of changes) {
      if (change.type !== "select") continue
      next ??= new Set(selectedEdges)
      if (change.selected) next.add(change.id)
      else next.delete(change.id)
    }
    if (next) setSelectedEdges(next)
  }

  function onConnect(connection: FlowConnection) {
    if (running) return
    const link = { source: connection.source, target: connection.target, targetHandle: connection.targetHandle ?? "in" }
    const check = canConnect(graphRef.current, link)
    if (!check.ok) return showHint(check.reason)
    commit((graph) => ({ ...graph, edges: [...graph.edges, { id: edgeId(link.source, link.target, link.targetHandle), ...link }] }))
  }

  function showHint(text: string) {
    window.clearTimeout(hintTimer.current)
    setHint(text)
    hintTimer.current = window.setTimeout(() => setHint(null), 5000)
  }

  function onConnectEnd(_event: MouseEvent | TouchEvent, state: FinalConnectionState) {
    if (state.isValid || !state.fromNode || !state.toNode || !state.toHandle || !state.fromHandle) return
    const fromSource = state.fromHandle.type === "source"
    const reason = refusal(graphRef.current, fromSource
      ? { source: state.fromNode.id, target: state.toNode.id, targetHandle: state.toHandle.id ?? "in", targetType: state.toHandle.type }
      : { source: state.toNode.id, target: state.fromNode.id, targetHandle: state.fromHandle.id ?? "in", targetType: state.toHandle.type === "source" ? "target" : "source" })
    if (reason) showHint(reason)
  }

  const selectedNodes = graph.nodes.filter((node) => selected.has(node.id))
  const focused = selectedNodes.length === 1 ? selectedNodes[0] : null
  const allProblems = graphProblems(graph, showProblems ? files : null)
  const failures = graph.nodes.filter((node) => statuses[node.id]?.status === "failed").map((node) => ({ id: node.id, name: nodeName(node.kind), error: statuses[node.id]?.error ?? "" }))
  const done = Object.values(statuses).filter((item) => item.status === "completed").length
  const total = Object.keys(statuses).length
  const canUndo = steps.undo > 0
  const canRedo = steps.redo > 0

  const status = running
    ? `Running ${done} of ${total}…`
    : `${graph.nodes.length} node${graph.nodes.length === 1 ? "" : "s"} · ${graph.edges.length} connection${graph.edges.length === 1 ? "" : "s"}`
  const iconButton = cn(barButton("ghost"), "px-0 @4xl:w-8")

  const topBar = (
    <EditorTopBar icon={Workflow} title="Workflow Builder"
      titleSlot={(
        <input
          aria-label="Workflow name" value={graph.name} maxLength={120} disabled={running} spellCheck={false}
          onChange={(event) => setGraph({ ...graphRef.current, name: event.target.value })}
          className="-mx-1.5 h-6 w-[min(260px,42cqw)] min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 text-[13px] leading-4 font-semibold tracking-tight text-foreground outline-none transition-colors hover:border-border focus:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-100"
        />
      )}
      subtitle={<span role="status" className="tabular-nums">{status}</span>}
      // Side by side these sit in the middle of the bar; stacked, on a row of their own.
      center={(
        <>
          <Link href="/workflow" className={barButton("ghost")} aria-label="All workflows" title="All workflows: saved ones and templates">
            <LayoutGrid className="size-3.5" aria-hidden="true" /><span className="hidden @6xl:inline" aria-hidden="true">Workflows</span>
          </Link>
          <span className="flex items-center gap-0.5" role="toolbar" aria-label="Edit">
            <BarDivider />
            <button ref={nodesToggle} type="button" className={cn(barButton("ghost"), "@[77rem]:hidden")} onClick={() => toggleSheet("nodes")} aria-label="Add node" title="Add a node" aria-expanded={paletteOpen} aria-controls="workflow-nodes">
              <Plus className="size-3.5" aria-hidden="true" /><span className="hidden @2xl:inline" aria-hidden="true">Add node</span>
            </button>
            <button type="button" className={iconButton} onClick={() => travel("undo")} disabled={running || !canUndo} aria-label="Undo" title="Undo (Ctrl Z)" aria-keyshortcuts="Control+Z"><Undo2 className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={iconButton} onClick={() => travel("redo")} disabled={running || !canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)" aria-keyshortcuts="Control+Shift+Z"><Redo2 className="size-3.5" aria-hidden="true" /></button>
          </span>
        </>
      )}
      end={(
        <span className="flex items-center gap-0.5" role="toolbar" aria-label="Workflow">
          {/* Side by side: the file actions as icons. Stacked: in the More menu, to keep one row. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(iconButton, "@4xl:hidden")} aria-label="More" title="New, open, export or save"><Ellipsis className="size-4" aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-56 rounded-xl p-1.5">
              <DropdownMenuItem className="min-h-11" disabled={running} onSelect={() => replaceGraph(emptyGraph(), BLANK_NOTE)}><FilePlus2 aria-hidden="true" /> New workflow</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" disabled={running} onSelect={() => importInput.current?.click()}><FolderOpen aria-hidden="true" /> Import a workflow file</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" disabled={running} onSelect={exportGraph}><FileDown aria-hidden="true" /> Export as a file</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" disabled={running} onSelect={save}><Save aria-hidden="true" /> Save on this device</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="hidden items-center gap-0.5 @4xl:flex">
            <button type="button" className={iconButton} onClick={() => replaceGraph(emptyGraph(), BLANK_NOTE)} disabled={running} aria-label="New" title="New workflow"><FilePlus2 className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={iconButton} onClick={() => importInput.current?.click()} disabled={running} aria-label="Import" title="Import a workflow file (.json)"><FolderOpen className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={iconButton} onClick={exportGraph} disabled={running} aria-label="Export" title="Export as a workflow file (.json)"><FileDown className="size-3.5" aria-hidden="true" /></button>
            <button type="button" className={iconButton} onClick={save} disabled={running} aria-label="Save" title="Save on this device (Ctrl S)" aria-keyshortcuts="Control+S"><Save className="size-3.5" aria-hidden="true" /></button>
            <BarDivider />
          </span>
          <button ref={detailsToggle} type="button" className={iconButton} onClick={() => toggleSheet("details")} aria-label="Details" title="Details: problems, results and node settings" aria-expanded={panelOpen} aria-controls="workflow-details"><PanelRight className="size-3.5" aria-hidden="true" /></button>
          {running
            ? <button type="button" className={cn(barButton("outline"), "ml-1.5")} onClick={cancel} aria-label="Cancel"><Square className="size-3 fill-current" aria-hidden="true" /> Cancel</button>
            : <button type="button" className={cn(barButton("primary"), "ml-1.5")} onClick={() => void run()} disabled={reading} aria-label="Run" title="Run the workflow (Ctrl Enter)" aria-keyshortcuts="Control+Enter"><Play className="size-3 fill-current" aria-hidden="true" /> Run</button>}
        </span>
      )} />
  )

  return (
    <EditorFrame topBar={topBar} layoutId="workflow-builder" fill>
      {passwordDialog}
      <input ref={fileInput} type="file" multiple className="sr-only" tabIndex={-1} aria-label={inputLabel(focused?.kind)} onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />
      <input ref={folderInput} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Add a folder" {...{ webkitdirectory: "" }} onChange={(event) => { if (event.target.files) void addFiles(event.target.files, true); event.target.value = "" }} />
      <input ref={importInput} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Import workflow file" onChange={(event) => { void importGraph(event.target.files); event.target.value = "" }} />

      <div ref={editorRef} className="@container relative flex min-h-0 flex-1">
        {/* A scrim behind whichever sheet is open, only while it is a sheet. */}
        {(paletteOpen || panelOpen) && (
          <button type="button" aria-label="Close" tabIndex={-1} onClick={closeSheets}
            className={`absolute inset-0 z-20 bg-black/25 ${panelOpen ? "@3xl:hidden" : "@2xl:hidden"}`} />
        )}

        <aside
          ref={paletteRef}
          id="workflow-nodes"
          aria-label="Nodes"
          tabIndex={-1}
          onKeyDown={(event) => { if (event.key === "Escape" && paletteOpen) { event.stopPropagation(); closeSheets() } }}
          // A sheet on a phone, a card over the canvas's left edge when the canvas would be under about 900px
          // beside it, and a column on wide screens.
          className={`${paletteOpen ? "flex" : "hidden"} absolute inset-x-0 bottom-0 z-30 max-h-[78%] min-h-[55%] flex-col rounded-t-2xl border-t border-border bg-popover shadow-[0_-12px_40px_rgb(0_0_0/0.18)] outline-none
            @2xl:inset-x-auto @2xl:top-3 @2xl:bottom-3 @2xl:left-3 @2xl:max-h-none @2xl:min-h-0 @2xl:w-[272px] @2xl:rounded-xl @2xl:border @2xl:bg-popover/95 @2xl:shadow-[0_12px_40px_rgb(0_0_0/0.16)] @2xl:backdrop-blur-xl
            @[77rem]:static @[77rem]:z-auto @[77rem]:flex @[77rem]:w-[272px] @[77rem]:shrink-0 @[77rem]:rounded-none @[77rem]:border-0 @[77rem]:border-r @[77rem]:bg-card/30 @[77rem]:shadow-none @[77rem]:backdrop-blur-none`}
        >
          <div className="flex items-center justify-between pt-3 pr-2 pl-4 @[77rem]:hidden">
            <p className="text-[13px] font-semibold">Add a node</p>
            <button type="button" onClick={closeSheets} aria-label="Close nodes" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground @2xl:size-8"><X className="size-4" aria-hidden="true" /></button>
          </div>
          <NodePalette onAdd={(kind) => addNode(kind)} disabled={running} focusCategory={focusCategory} />
        </aside>

        <div
          ref={canvasRef}
          className="workflow-flow relative min-w-0 flex-1 bg-muted/30 dark:bg-black/20"
          data-testid="workflow-canvas"
          // Enter or Space on a focused node selects it (React Flow); like a click, that also opens its settings sheet.
          onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && (event.target as HTMLElement).classList.contains("react-flow__node")) setPanelOpen(true) }}
          onDragOver={(event) => { if (event.dataTransfer.types.includes(NODE_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy" } }}
          onDrop={(event) => {
            const kind = event.dataTransfer.getData(NODE_DRAG_TYPE)
            if (!isNodeKind(kind)) return
            event.preventDefault()
            const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
            addNode(kind, { x: at.x - NODE_WIDTH / 2, y: at.y - 24 })
          }}
        >
          <ReactFlow<CardNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            isValidConnection={(connection) => canConnect(graphRef.current, { source: connection.source, target: connection.target, targetHandle: connection.targetHandle }).ok}
            onDelete={({ nodes: removedNodes, edges: removedEdges }) => removeElements(removedNodes.map((node) => node.id), removedEdges.map((edge) => edge.id))}
            onNodeDragStart={() => commit((current) => ({ ...current }), null, true)}
            onNodeClick={() => setPanelOpen(true)}
            onPaneClick={() => { setSelected(new Set()); setSelectedEdges(new Set()); setPanelOpen(false); setPaletteOpen(false) }}
            onMove={(event) => { if (event) userMoved.current = true }}
            nodesDraggable={!running}
            nodesConnectable={!running}
            elementsSelectable
            deleteKeyCode={running ? null : ["Backspace", "Delete"]}
            multiSelectionKeyCode={["Meta", "Control"]}
            selectionKeyCode="Shift"
            snapToGrid
            snapGrid={[20, 20]}
            colorMode={dark ? "dark" : "light"}
            minZoom={0.2}
            maxZoom={1.75}
            connectionRadius={28}
          >
            {message && (
              <Panel position="top-center" className="!mx-3 !mt-3 max-w-[min(560px,calc(100%-24px))]">
                <p className={`flex items-start gap-2 rounded-xl border bg-popover/95 px-3 py-2 text-[12px] leading-4 shadow-[0_8px_24px_rgb(0_0_0/0.12)] backdrop-blur-xl ${message.tone === "error" ? "border-[var(--wf-fail)]/40 text-[var(--wf-fail)]" : "border-border text-foreground"}`} role={message.tone === "error" ? "alert" : "status"}>
                  <span className="min-w-0 flex-1">{message.text}</span>
                  <button type="button" aria-label="Dismiss message" onClick={() => setMessage(null)} className="-my-0.5 flex size-5 shrink-0 items-center justify-center rounded-md opacity-60 outline-none hover:bg-foreground/[0.06] hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3.5" aria-hidden="true" /></button>
                </p>
              </Panel>
            )}
            <ConnectionHint hint={hint} graph={graph} />
            {graph.nodes.length === 0 && (
              <Panel position="top-center" className="!mt-24 pointer-events-none">
                <p className="max-w-64 rounded-xl border border-dashed border-border bg-background/60 px-4 py-3 text-center text-[12px] leading-5 text-muted-foreground backdrop-blur">Empty canvas. Add an input node to begin, then the steps you want and a Download.</p>
              </Panel>
            )}
            <Background gap={20} size={1.2} />
            <Controls showInteractive={false} position="bottom-left"
              onZoomIn={() => { userMoved.current = true }} onZoomOut={() => { userMoved.current = true }}
              onFitView={() => { userMoved.current = false; frame() }} />
            <MiniMap pannable zoomable position="bottom-right" className="!hidden @3xl:!block" style={{ width: 150, height: 96 }} nodeBorderRadius={10}
              nodeColor={(node) => `var(--wf-${NODE_CATALOG[(node as CardNode).data.node.kind].category})`} />
          </ReactFlow>
        </div>

        <aside
          ref={panelRef}
          id="workflow-details"
          aria-label="Node settings"
          tabIndex={-1}
          onKeyDown={(event) => { if (event.key === "Escape" && panelOpen) { event.stopPropagation(); closeSheets() } }}
          // Only while a node is selected or Details is open: a sheet on a phone, a card over the canvas otherwise.
          className={`${panelOpen ? "block" : "hidden"} ${focused || panelOpen ? "@3xl:block" : "@3xl:hidden"} absolute inset-x-0 bottom-0 z-30 max-h-[78%] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-border bg-popover p-4 shadow-[0_-12px_40px_rgb(0_0_0/0.18)] outline-none
            @3xl:inset-x-auto @3xl:top-3 @3xl:right-3 @3xl:bottom-auto @3xl:max-h-[calc(100%-24px)] @3xl:w-[300px] @3xl:rounded-xl @3xl:border @3xl:bg-popover/95 @3xl:shadow-[0_12px_40px_rgb(0_0_0/0.16)] @3xl:backdrop-blur-xl`}
        >
          {focused ? (
            <NodeInspector
              node={focused}
              files={files[focused.id] ?? []}
              state={statuses[focused.id]}
              problem={problemByNode.get(focused.id)?.error ?? problemByNode.get(focused.id)?.warning}
              output={outputs.find((output) => output.nodeId === focused.id)}
              disabled={running}
              reading={reading}
              onOption={(key, value) => setOption(focused.id, key, value)}
              onPickFiles={() => pickFiles(focused.id)}
              onPickFolder={() => pickFolder(focused.id)}
              onRemoveFile={(index) => { setFiles((current) => ({ ...current, [focused.id]: (current[focused.id] ?? []).filter((_, other) => other !== index) })); clearRun() }}
              onDuplicate={() => duplicate([focused.id])}
              onDelete={() => removeElements([focused.id], [])}
              onDownload={(output) => void deliver(output)}
              onClose={() => { closeSheets(); setSelected(new Set()) }}
            />
          ) : (
            <WorkflowOverview
              problems={allProblems}
              failures={failures}
              outputs={outputs}
              nodeCount={graph.nodes.length}
              onDownload={(output) => void deliver(output)}
              onSelect={(nodeId) => { setSelected(new Set([nodeId])); setPanelOpen(true) }}
            />
          )}
          {selectedNodes.length > 1 && (
            <div className="mt-5 space-y-2 border-t border-border pt-4 text-xs">
              <p className="text-muted-foreground">{selectedNodes.length} nodes selected.</p>
              <div className="flex gap-2">
                <ActionButton tone="secondary" size="sm" disabled={running} onClick={() => duplicate(selected)}>Duplicate</ActionButton>
                <ActionButton tone="secondary" size="sm" disabled={running} onClick={() => removeElements([...selected], [])}>Delete</ActionButton>
              </div>
            </div>
          )}
        </aside>
      </div>
    </EditorFrame>
  )
}

/** Why a connection dropped on a socket was refused, or null when that socket was the wrong end to drop on. */
function refusal(graph: WorkflowGraph, link: { source: string; target: string; targetHandle: string; targetType: string }) {
  if (link.targetType !== "target") return "Connect a node’s right dot (what it gives) to another node’s left dot (what it takes)."
  const check = canConnect(graph, link)
  return check.ok ? null : check.reason
}

/** While a connection is dragged over a socket that won't take it, says why; after a refused drop, keeps saying it a moment. */
function ConnectionHint({ hint, graph }: { hint: string | null; graph: WorkflowGraph }) {
  const connection = useConnection()
  let live: string | null = null
  if (connection.inProgress && connection.toHandle && connection.isValid === false) {
    const fromSource = connection.fromHandle.type === "source"
    live = refusal(graph, fromSource
      ? { source: connection.fromNode.id, target: connection.toHandle.nodeId, targetHandle: connection.toHandle.id ?? "in", targetType: connection.toHandle.type }
      : { source: connection.toHandle.nodeId, target: connection.fromNode.id, targetHandle: connection.fromHandle.id ?? "in", targetType: connection.toHandle.type === "source" ? "target" : "source" })
  }
  const text = live ?? hint
  if (!text) return null
  return (
    <Panel position="bottom-center" className="!mb-4 max-w-[min(480px,calc(100%-24px))]">
      <p role="alert" className="rounded-xl border border-[var(--wf-fail)]/40 bg-popover/95 px-3 py-1.5 text-center text-[12px] leading-4 text-foreground shadow-[0_8px_24px_rgb(0_0_0/0.12)] backdrop-blur-xl" data-testid="connection-hint">
        {text}
      </p>
    </Panel>
  )
}

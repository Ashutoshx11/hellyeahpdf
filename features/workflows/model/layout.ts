import type { WorkflowGraph } from "./graph.ts"

/** How the canvas opens a workflow: where its nodes go (for a fresh one) and the view that shows them. */

export type Box = { x: number; y: number; width: number; height: number }
export type Viewport = { x: number; y: number; zoom: number }
type Size = { width: number; height: number }

export const NODE_WIDTH = 236
export const COLUMN_PITCH = 280
export const ROW_GAP = 56
// A single column (a phone) packs its rows closer, so more of the workflow fits on screen.
const COLUMN_ROW_GAP = 40
/** Space kept clear around the graph when it is fitted, in screen pixels; the zoom buttons sit on the left. */
export const INSET = { top: 24, right: 24, bottom: 24, left: 56 }
const MAX_ZOOM = 1

/** Nodes in reading order: each after the nodes that feed it, otherwise in the order they were added. */
export function flowOrder(graph: Pick<WorkflowGraph, "nodes" | "edges">) {
  const ids = graph.nodes.map((node) => node.id)
  const waiting = new Map(ids.map((id) => [id, 0]))
  for (const edge of graph.edges) if (waiting.has(edge.source) && waiting.has(edge.target)) waiting.set(edge.target, waiting.get(edge.target)! + 1)
  const order: string[] = []
  const done = new Set<string>()
  while (order.length < ids.length) {
    // The first node with nothing left feeding it; a cycle (never valid, but possible in a file) takes the first left.
    const next = ids.find((id) => !done.has(id) && waiting.get(id) === 0) ?? ids.find((id) => !done.has(id))!
    done.add(next)
    order.push(next)
    for (const edge of graph.edges) if (edge.source === next && waiting.has(edge.target)) waiting.set(edge.target, waiting.get(edge.target)! - 1)
  }
  return order
}

/** Rows of `columns` nodes, left to right then down; each row is as tall as its tallest node. */
export function gridLayout(order: string[], columns: number, heights: Record<string, number>) {
  const positions: Record<string, { x: number; y: number }> = {}
  const gap = columns === 1 ? COLUMN_ROW_GAP : ROW_GAP
  let top = 0
  for (let start = 0; start < order.length; start += columns) {
    const row = order.slice(start, start + columns)
    row.forEach((id, column) => { positions[id] = { x: column * COLUMN_PITCH, y: top } })
    top += Math.max(...row.map((id) => heights[id] ?? 0)) + gap
  }
  const width = (Math.min(columns, order.length) - 1) * COLUMN_PITCH + NODE_WIDTH
  return { positions, box: { x: 0, y: 0, width, height: Math.max(0, top - gap) } }
}

/** The zoom at which `box` fits `canvas` with padding, never above 100%. */
export function fitZoom(box: Size, canvas: Size) {
  return Math.min(MAX_ZOOM, (canvas.width - INSET.left - INSET.right) / Math.max(box.width, 1), (canvas.height - INSET.top - INSET.bottom) / Math.max(box.height, 1))
}

/**
 * Lays a fresh workflow out in the grid that shows it largest: the most columns that still fit the canvas at
 * `minZoom` (one row on a wide screen, rows of two on a laptop, one column on a phone). When none fits at `minZoom`
 * it is the widest grid that is no wider than the canvas, with `fits: false`: shown from its top (`viewOf`), it pans down.
 */
export function planGrid(graph: Pick<WorkflowGraph, "nodes" | "edges">, heights: Record<string, number>, canvas: Size, minZoom: number) {
  const order = flowOrder(graph)
  const count = order.length
  if (!count) return null
  let fallback: (ReturnType<typeof gridLayout> & { columns: number; zoom: number }) | null = null
  const tried = new Set<number>()
  for (let wanted = count; wanted >= 1; wanted--) {
    // Balanced rows: five nodes in rows of four would leave one alone, so they go in rows of three.
    const columns = Math.ceil(count / Math.ceil(count / wanted))
    if (tried.has(columns)) continue
    tried.add(columns)
    const layout = gridLayout(order, columns, heights)
    const zoom = fitZoom(layout.box, canvas)
    if (zoom >= minZoom) return { ...layout, columns, zoom, fits: true }
    if (!fallback && (columns === 1 || layout.box.width * minZoom <= canvas.width - INSET.left - INSET.right)) fallback = { ...layout, columns, zoom }
  }
  return { ...fallback!, fits: false }
}

/** The view showing `box` at `zoom`: centred inside the insets along each side it fits, otherwise from its start (top left). */
export function viewOf(box: Box, canvas: Size, zoom: number): Viewport {
  const along = (size: number, before: number, after: number, start: number, length: number) => length * zoom <= size - before - after
    ? before + (size - before - after - length * zoom) / 2 - start * zoom
    : before - start * zoom
  return { zoom, x: along(canvas.width, INSET.left, INSET.right, box.x, box.width), y: along(canvas.height, INSET.top, INSET.bottom, box.y, box.height) }
}

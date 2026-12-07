/**
 * Undo and redo for one person's own changes. Each step remembers how the elements it touched looked before and
 * after (null: the element didn't exist). Undoing writes the "before" copies back as new versions, so in a live
 * session it only takes back what this person did and the others receive the undo like any other change.
 */

import { bump, tombstone, type Board, type Element } from "./board.ts"

export type Step = { before: Record<string, Element | null>; after: Record<string, Element | null> }
export type History = { past: Step[]; future: Step[] }

export const MAX_STEPS = 200
export const emptyHistory: History = { past: [], future: [] }

/** A step from the elements a change touched: `before` as they were (looked up on the old board), `after` as written. */
export function stepFor(before: Board, after: readonly Element[]): Step | null {
  const step: Step = { before: {}, after: {} }
  for (const element of after) {
    const previous = before[element.id]
    step.before[element.id] = previous && !previous.deleted ? previous : null
    step.after[element.id] = element.deleted ? null : element
  }
  return Object.keys(step.after).length ? step : null
}

export function record(history: History, step: Step | null): History {
  if (!step) return history
  return { past: [...history.past, step].slice(-MAX_STEPS), future: [] }
}

/** Writes one side of a step back onto the board as new versions by `by`. Returns the elements to put and send. */
function restore(board: Board, target: Record<string, Element | null>, by: string): Element[] {
  const out: Element[] = []
  for (const [id, wanted] of Object.entries(target)) {
    const current = board[id]
    if (wanted === null) {
      if (current && !current.deleted) out.push(tombstone(current, by))
    } else {
      const alive: Element = { ...wanted }
      delete alive.deleted
      out.push(bump(alive, by, Math.max(current?.v ?? 0, wanted.v)))
    }
  }
  return out
}

export function undo(history: History, board: Board, by: string): { history: History; changes: Element[] } | null {
  const step = history.past.at(-1)
  if (!step) return null
  return { history: { past: history.past.slice(0, -1), future: [...history.future, step] }, changes: restore(board, step.before, by) }
}

export function redo(history: History, board: Board, by: string): { history: History; changes: Element[] } | null {
  const step = history.future.at(-1)
  if (!step) return null
  return { history: { past: [...history.past, step], future: history.future.slice(0, -1) }, changes: restore(board, step.after, by) }
}

/**
 * Undo and redo over immutable snapshots. Each step keeps the whole document, which is cheap because
 * operations share every layer they don't change. A burst of edits with the same `key` (a slider being
 * dragged, the arrow keys held down) becomes one step, so undo goes back to before the burst.
 */

export const HISTORY_LIMIT = 100
/** Edits with the same key closer together than this merge into one undo step. */
export const COALESCE_MS = 800

export type History<T> = {
  past: T[]
  present: T
  future: T[]
  /** The key and time of the last edit, for merging bursts. */
  lastKey: string | null
  lastAt: number
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastKey: null, lastAt: 0 }
}

export type PushOptions = { key?: string; now?: number; limit?: number }

export function push<T>(history: History<T>, next: T, options: PushOptions = {}): History<T> {
  if (Object.is(next, history.present)) return history
  const now = options.now ?? Date.now()
  const key = options.key ?? null
  const merge = key !== null && key === history.lastKey && now - history.lastAt < COALESCE_MS && history.past.length > 0
  if (merge) return { ...history, present: next, future: [], lastAt: now }
  const limit = Math.max(1, options.limit ?? HISTORY_LIMIT)
  const past = [...history.past, history.present]
  if (past.length > limit) past.splice(0, past.length - limit)
  return { past, present: next, future: [], lastKey: key, lastAt: now }
}

/** Replaces the present without a new undo step (used for values derived from the document, like text height). */
export function replacePresent<T>(history: History<T>, next: T): History<T> {
  return Object.is(next, history.present) ? history : { ...history, present: next }
}

export const canUndo = <T>(history: History<T>) => history.past.length > 0
export const canRedo = <T>(history: History<T>) => history.future.length > 0

export function undo<T>(history: History<T>): History<T> {
  if (!history.past.length) return history
  const past = history.past.slice(0, -1)
  return { past, present: history.past[history.past.length - 1], future: [history.present, ...history.future], lastKey: null, lastAt: 0 }
}

export function redo<T>(history: History<T>): History<T> {
  if (!history.future.length) return history
  const [present, ...future] = history.future
  return { past: [...history.past, history.present], present, future, lastKey: null, lastAt: 0 }
}

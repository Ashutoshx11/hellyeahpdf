/** The parts of EmbedPDF's redaction events the tracker needs. */
export type PendingMark = { id: string; text?: string }
export type RedactionChange =
  | { kind: "pending"; documentId: string; pending: Record<number, PendingMark[]> }
  | { kind: "removed"; documentId: string; id: string }
  | { kind: "cleared"; documentId: string }

/**
 * Works out which redaction marks were actually applied, so their text can be scrubbed from the rest of
 * the file. A mark that leaves the pending list was applied unless the user removed it or cleared all.
 */
export function createRedactionTracker() {
  const pending = new Map<string, Map<string, string | undefined>>()
  const discarded = new Map<string, Set<string>>()
  const applied = new Map<string, Map<string, string | undefined>>()
  const of = <T>(store: Map<string, T>, documentId: string, create: () => T) => {
    if (!store.has(documentId)) store.set(documentId, create())
    return store.get(documentId)!
  }

  function record(change: RedactionChange) {
    const current = of(pending, change.documentId, () => new Map<string, string | undefined>())
    const removed = of(discarded, change.documentId, () => new Set<string>())
    if (change.kind === "removed") { removed.add(change.id); return }
    if (change.kind === "cleared") { for (const id of current.keys()) removed.add(id); return }
    const next = new Map<string, string | undefined>()
    for (const marks of Object.values(change.pending)) {
      for (const mark of marks) next.set(mark.id, mark.text ?? current.get(mark.id))
    }
    const done = of(applied, change.documentId, () => new Map<string, string | undefined>())
    for (const [id, text] of current) {
      if (next.has(id)) continue
      if (removed.has(id)) removed.delete(id)
      else done.set(id, text)
    }
    // A mark that reappears (e.g. after undo) is pending again, not applied.
    for (const id of next.keys()) done.delete(id)
    pending.set(change.documentId, next)
  }

  /** Text of applied marks, one entry per line, without duplicates. Area marks carry no text. */
  function appliedTexts(documentId: string) {
    const texts = new Map<string, string>()
    for (const text of applied.get(documentId)?.values() ?? []) {
      for (const line of text?.split(/[\r\n]+/) ?? []) {
        const trimmed = line.trim()
        if (trimmed && !texts.has(trimmed.toLowerCase())) texts.set(trimmed.toLowerCase(), trimmed)
      }
    }
    return [...texts.values()]
  }

  function forget(documentId: string) {
    pending.delete(documentId)
    discarded.delete(documentId)
    applied.delete(documentId)
  }

  return { record, appliedTexts, forget }
}

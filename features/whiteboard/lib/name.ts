/** The name this person goes by on live boards, remembered in this browser (and kept in memory if storage is off). */

const NAME_KEY = "hell-yeah-whiteboard-name"
const listeners = new Set<() => void>()
let current: string | undefined

export function readName(): string {
  if (current === undefined) {
    try {
      current = localStorage.getItem(NAME_KEY) ?? ""
    } catch {
      current = ""
    }
  }
  return current
}

export function writeName(next: string) {
  current = next
  try {
    if (next.trim()) localStorage.setItem(NAME_KEY, next)
    else localStorage.removeItem(NAME_KEY)
  } catch {}
  for (const listener of listeners) listener()
}

export function subscribeToName(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

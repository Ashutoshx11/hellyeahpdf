import { WebSocketServer, type WebSocket } from "ws"

type NostrEvent = { id: string; kind: number; created_at: number; tags: string[][]; content: string }
type Filter = { kinds?: number[]; since?: number; "#x"?: string[] }

function matches(event: NostrEvent, filter: Filter) {
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false
  if (filter.since !== undefined && event.created_at < filter.since) return false
  const topics = filter["#x"]
  if (topics && !event.tags.some((tag) => tag[0] === "x" && topics.includes(tag[1]))) return false
  return true
}

/**
 * Just enough of a Nostr relay (NIP-01 EVENT, REQ, CLOSE) for two browsers to find each other in
 * tests, so they never depend on public relays. Keeps recent events so late joiners see offers.
 */
export async function startNostrRelay() {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 })
  await new Promise<void>((resolve) => server.once("listening", () => resolve()))
  const subscriptions = new Map<WebSocket, Map<string, Filter[]>>()
  const events: NostrEvent[] = []
  let published = 0

  server.on("connection", (socket) => {
    const subs = new Map<string, Filter[]>()
    subscriptions.set(socket, subs)
    socket.on("close", () => subscriptions.delete(socket))
    socket.on("message", (raw) => {
      let message: unknown
      try { message = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(message)) return
      const [type, ...rest] = message
      if (type === "EVENT") {
        const event = rest[0] as NostrEvent
        published += 1
        socket.send(JSON.stringify(["OK", event.id, true, ""]))
        events.push(event)
        if (events.length > 2000) events.shift()
        for (const [other, otherSubs] of subscriptions) {
          for (const [id, filters] of otherSubs) if (filters.some((filter) => matches(event, filter))) other.send(JSON.stringify(["EVENT", id, event]))
        }
      } else if (type === "REQ") {
        const [id, ...filters] = rest as [string, ...Filter[]]
        subs.set(id, filters)
        for (const event of events) if (filters.some((filter) => matches(event, filter))) socket.send(JSON.stringify(["EVENT", id, event]))
        socket.send(JSON.stringify(["EOSE", id]))
      } else if (type === "CLOSE") {
        subs.delete(rest[0] as string)
      }
    })
  })

  const { port } = server.address() as { port: number }
  return {
    url: `ws://127.0.0.1:${port}`,
    get published() { return published },
    close: () => new Promise<void>((resolve) => {
      for (const socket of server.clients) socket.terminate()
      server.close(() => resolve())
    }),
  }
}

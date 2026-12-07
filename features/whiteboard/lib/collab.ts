import { joinRoom, type Room, type RoomError } from "trystero"

import type { Element } from "../model/board.ts"
import { batches, MAX_PEOPLE, readCursor, readHello, readOps, roomIdFor, type CursorMessage } from "../model/session.ts"

const APP_ID = "hellyeah.whiteboard.v1"
/**
 * Relays only pass the encrypted "how to reach me" notes between browsers; the drawing never touches them. The same
 * setting as P2P File Share: a JSON list of wss:// URLs saved here replaces the public relays (tests, self-hosting).
 */
const RELAYS_KEY = "hell-yeah-pdf-p2p-relays"
/** The biggest message we accept: one batch of elements, with room to spare. */
const MAX_MESSAGE_BYTES = 4 * 1024 * 1024

function customRelays() {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RELAYS_KEY) ?? "null")
    if (Array.isArray(list) && list.length && list.every((url) => typeof url === "string" && /^wss?:\/\//.test(url))) return list as string[]
  } catch {}
  return undefined
}

export type LiveHandlers = {
  joined: (peerId: string) => void
  left: (peerId: string) => void
  elements: (elements: Element[], peerId: string) => void
  cursor: (cursor: CursorMessage, peerId: string) => void
  /** Someone said what they want to be called (null: no name, use their animal). */
  named: (name: string | null, peerId: string) => void
  problem: (message: string) => void
}

export type LiveBoard = {
  /** Sends changed elements to everyone, or to one person (a newcomer catching up). */
  send: (elements: readonly Element[], peerId?: string) => void
  cursor: (cursor: CursorMessage) => void
  /** Tells everyone (or one newcomer) this person's name. */
  hello: (name: string | null, peerId?: string) => void
  leave: () => Promise<void>
}

function describe(error: Pick<RoomError, "code">) {
  switch (error.code) {
    case "relay-failed":
      return "Couldn’t reach the connection service. Check your internet connection and try again."
    case "peer-connect-failed":
      return "Found someone, but your networks won’t let you connect directly. Try the same Wi-Fi, or turn off a VPN."
    case "decrypt-failed":
    case "handshake-failed":
      return "Someone tried to join with a different code."
    case "room-full":
      return "This board already has the most people it can take."
    default:
      return null
  }
}

/** Joins the board named by `code`. Only browsers with the same code can read each other's connection offers. */
export async function joinLiveBoard(code: string, handlers: LiveHandlers): Promise<LiveBoard> {
  const urls = customRelays()
  const room: Room = joinRoom({
    appId: APP_ID,
    password: code,
    maxUsers: MAX_PEOPLE,
    identity: "none",
    maxReceiveBytes: MAX_MESSAGE_BYTES,
    ...(urls ? { relayConfig: { urls, redundancy: urls.length } } : {}),
  }, await roomIdFor(code))

  const ops = room.makeAction<{ elements: Element[] }>("ops")
  const cursor = room.makeAction<CursorMessage>("cursor")
  const hello = room.makeAction<{ name: string | null }>("hello")

  room.onPeerJoin(({ peerId }) => handlers.joined(peerId))
  room.onPeerLeave(({ peerId }) => handlers.left(peerId))
  room.onError((error) => {
    const message = describe(error)
    if (message) handlers.problem(message)
  })
  ops.onMessage((data, { peerId }) => {
    const message = readOps(data)
    if (message?.elements.length) handlers.elements(message.elements, peerId)
  })
  cursor.onMessage((data, { peerId }) => {
    const message = readCursor(data)
    if (message !== undefined) handlers.cursor(message, peerId)
  })
  hello.onMessage((data, { peerId }) => {
    const message = readHello(data)
    if (message) handlers.named(message.name, peerId)
  })

  const quiet = (promise: Promise<unknown>) => void promise.catch(() => undefined)
  return {
    send: (elements, peerId) => {
      for (const batch of batches(elements)) quiet(ops.send({ elements: batch }, peerId ? { target: peerId } : {}))
    },
    cursor: (position) => quiet(cursor.send(position)),
    hello: (name, peerId) => quiet(hello.send({ name }, peerId ? { target: peerId } : {})),
    leave: () => room.leave(),
  }
}

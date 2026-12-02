import { joinRoom, type Room, type RoomError } from "trystero"

import { PIECE_BYTES, readControl, readPieceHeader, type Control, type PieceHeader } from "../model/protocol.ts"
import { roomIdFor } from "../model/share-code.ts"

const APP_ID = "hellyeahpdf.p2p-share.v1"
/** One sender and up to eight receivers. */
const MAX_PEOPLE = 9
/**
 * Relays only pass the encrypted "how to reach me" notes between the two browsers; the files never
 * touch them. A JSON list of wss:// URLs saved here replaces the public relays (tests, self-hosting).
 */
export const RELAYS_KEY = "hell-yeah-pdf-p2p-relays"

function customRelays() {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RELAYS_KEY) ?? "null")
    if (Array.isArray(list) && list.length && list.every((url) => typeof url === "string" && /^wss?:\/\//.test(url))) return list as string[]
  } catch {}
  return undefined
}

export type SessionHandlers = {
  peerJoined: (peerId: string) => void
  peerLeft: (peerId: string) => void
  control: (message: Control, peerId: string) => void
  piece: (header: PieceHeader, bytes: Uint8Array, peerId: string) => void
  /** Something went wrong that the person should hear about. `peerId` when it concerns one device. */
  problem: (message: string, peerId?: string) => void
}

export type Session = {
  sendControl: (message: Control, peerId?: string) => Promise<void>
  sendPiece: (header: PieceHeader, bytes: Blob, peerId: string, signal: AbortSignal) => Promise<void>
  leave: () => Promise<void>
}

/** What each connection problem means for someone sharing files. */
export function describeRoomError(error: Pick<RoomError, "code">) {
  switch (error.code) {
    case "relay-failed":
      return "Couldn’t reach the connection service. Check your internet connection and try again."
    case "peer-connect-failed":
      return "Found the other device, but your networks won’t let the two connect directly. Try both on the same Wi-Fi, or turn off a VPN."
    case "decrypt-failed":
    case "handshake-failed":
      return "Another device tried to join with a different code. Check the code matches."
    case "room-full":
      return "This share already has the most devices it can take."
    default:
      return null
  }
}

/** Joins the share named by `code`. Only devices with the same code can read the connection offers. */
export async function openSession(code: string, handlers: SessionHandlers): Promise<Session> {
  const urls = customRelays()
  const room: Room = joinRoom({
    appId: APP_ID,
    password: code,
    maxUsers: MAX_PEOPLE,
    identity: "none",
    // A piece plus its header; anything bigger is not something we sent.
    maxReceiveBytes: PIECE_BYTES + 64 * 1024,
    ...(urls ? { relayConfig: { urls, redundancy: urls.length } } : {}),
  }, await roomIdFor(code))

  const control = room.makeAction<Control>("control")
  const piece = room.makeAction<Blob>("piece")

  room.onPeerJoin(({ peerId }) => handlers.peerJoined(peerId))
  room.onPeerLeave(({ peerId }) => handlers.peerLeft(peerId))
  room.onError((error) => {
    const message = describeRoomError(error)
    if (message) handlers.problem(message, "peerId" in error ? error.peerId : undefined)
  })
  control.onMessage((data, { peerId }) => {
    const message = readControl(data)
    if (message) handlers.control(message, peerId)
  })
  piece.onMessage((data: unknown, { peerId, metadata }) => {
    const header = readPieceHeader(metadata)
    const bytes = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null
    if (header && bytes) handlers.piece(header, bytes, peerId)
  })

  return {
    sendControl: (message, peerId) => control.send(message, peerId ? { target: peerId } : {}),
    sendPiece: (header, bytes, peerId, signal) => piece.send(bytes, { target: peerId, metadata: header, signal }),
    leave: () => room.leave(),
  }
}

/**
 * Drawing together: the room code, the link, and what the browsers say to each other. A room code names the room and
 * is also its password: the relays that introduce the browsers see only a hash of it, and the connection offers they
 * carry are encrypted with it. After that the drawing goes browser to browser; no server stores the board.
 */

import { readElements, type Element, type Point, LIMITS } from "./board.ts"

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
export const CODE_LENGTH = 16
/** Up to eight people on one board. */
export const MAX_PEOPLE = 8
/** Elements per message; a big board goes to a newcomer in several. */
export const ELEMENTS_PER_MESSAGE = 400

/** A fresh random code (80 bits), grouped for reading aloud: 7K2Q-M9XD-4TRB-HC0W. */
export function createRoomCode(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)) {
  const bytes = random(new Uint8Array(CODE_LENGTH))
  return formatCode(Array.from(bytes, (byte) => ALPHABET[byte & 31]).join(""))
}

function formatCode(code: string) {
  return code.match(/.{1,4}/g)!.join("-")
}

function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Reads a typed or pasted code (any case, with or without dashes, Crockford look-alikes) or a whole board link. */
export function parseRoomCode(input: string) {
  const fromLink = /[#&?]join=([^&\s]+)/i.exec(input)
  const raw = (fromLink ? decode(fromLink[1]) : input).toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
  if (raw.length !== CODE_LENGTH || [...raw].some((char) => !ALPHABET.includes(char))) return null
  return formatCode(raw)
}

/** The link others open. The code sits after #, so it never reaches any server. */
export function roomLink(origin: string, code: string) {
  return `${origin}/tools/whiteboard#join=${code}`
}

/** The room name relays see: a hash of the code, so knowing the room doesn't give away the password. */
export async function roomIdFor(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hell-yeah/whiteboard/${code}`))
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/** Changed elements, as many as fit one message. */
export type OpsMessage = { elements: Element[] }
/** Where someone's pointer is on the board, or null when it left. `laser` marks a laser pointer stroke. */
export type CursorMessage = { x: number; y: number; laser?: true } | null
/** The name someone gave themselves, or null to go back to their animal name. */
export type HelloMessage = { name: string | null }

/** Longest name shown on a pointer. */
export const MAX_NAME = 24

export function readOps(value: unknown): OpsMessage | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const elements = readElements((value as { elements?: unknown }).elements, ELEMENTS_PER_MESSAGE)
  return elements ? { elements } : null
}

export function readCursor(value: unknown): CursorMessage | undefined {
  if (value === null) return null
  if (typeof value !== "object" || Array.isArray(value)) return undefined
  const { x, y } = value as Partial<Point>
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= LIMITS.coordinate
  if (!ok(x) || !ok(y)) return undefined
  return (value as { laser?: unknown }).laser === true ? { x, y, laser: true } : { x, y }
}

/** A name as typed: no control or invisible characters, spaces tidied, at most MAX_NAME characters. Empty is null. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const tidy = value.slice(0, 200).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim()
  return [...tidy].slice(0, MAX_NAME).join("").trim() || null
}

export function readHello(value: unknown): HelloMessage | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const name = (value as { name?: unknown }).name
  if (name !== null && typeof name !== "string") return null
  return { name: cleanName(name) }
}

/** Splits elements into messages small enough to send. */
export function batches(elements: readonly Element[], size = ELEMENTS_PER_MESSAGE): Element[][] {
  const out: Element[][] = []
  for (let index = 0; index < elements.length; index += size) out.push(elements.slice(index, index + size))
  return out
}

const NAMES = ["Otter", "Fox", "Panda", "Koala", "Heron", "Lynx", "Moth", "Robin", "Gecko", "Bison", "Orca", "Quokka", "Raven", "Tapir", "Yak", "Wren"]
const HUES = [12, 32, 145, 200, 225, 265, 300, 340]

/** A friendly name and colour for someone on the board, the same on every screen (it comes from their peer id). */
export function personFor(peerId: string) {
  let hash = 2166136261
  for (let index = 0; index < peerId.length; index++) hash = Math.imul(hash ^ peerId.charCodeAt(index), 16777619) >>> 0
  return { name: NAMES[hash % NAMES.length], hue: HUES[(hash >>> 8) % HUES.length] }
}

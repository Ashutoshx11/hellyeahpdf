/**
 * A share code names a room and is also its password: relays see only a hash of it, and the
 * connection offers they carry are encrypted with it. 16 Crockford base32 characters = 80 bits.
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
export const CODE_LENGTH = 16

/** A fresh random code, grouped for reading aloud: 7K2Q-M9XD-4TRB-HC0W. */
export function createShareCode(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)) {
  const bytes = random(new Uint8Array(CODE_LENGTH))
  return formatShareCode(Array.from(bytes, (byte) => ALPHABET[byte & 31]).join(""))
}

/**
 * Reads what someone typed or pasted: a code with or without dashes and spaces, in any case,
 * with Crockford's look-alikes (O→0, I/L→1), or a whole share link. Null when it isn't a code.
 */
export function parseShareCode(input: string) {
  const fromLink = /[#&?]join=([^&\s]+)/i.exec(input)
  const raw = (fromLink ? decode(fromLink[1]) : input).toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
  if (raw.length !== CODE_LENGTH || [...raw].some((char) => !ALPHABET.includes(char))) return null
  return formatShareCode(raw)
}

/** What a link's #join= holds, as written (even when it isn't a code), or null when the link has no #join=. */
export function linkedJoinText(hash: string) {
  const match = /[#&?]join=([^&]*)/i.exec(hash)
  return match ? decode(match[1]) : null
}

/** A cut-off link can end inside a %-escape; read that as plain text instead of throwing. */
function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function formatShareCode(code: string) {
  return code.match(/.{1,4}/g)!.join("-")
}

/** The link a receiver opens. The code sits after #, so it never reaches any server. */
export function shareLink(origin: string, code: string) {
  return `${origin}/tools/p2p-share#join=${code}`
}

/** The room name relays see: a hash of the code, so knowing the room doesn't give away the password. */
export async function roomIdFor(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hell-yeah-pdf/p2p-share/${code}`))
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

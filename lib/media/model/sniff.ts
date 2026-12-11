/**
 * Recognises containers from their first bytes, for files Mediabunny can't open: those worth handing to
 * ffmpeg (AVI, FLV, MPEG…) versus files that aren't media at all, which shouldn't cost a 30 MB engine download
 * just to be told so.
 */

const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length))

/** The container these bytes start, or null when they're nothing ffmpeg is known to read. */
export function sniffFfmpegContainer(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "AVI ") return "avi"
  if (ascii(bytes, 0, 3) === "FLV") return "flv"
  // ASF (WMV/WMA) header object GUID.
  if ([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11].every((value, index) => bytes[index] === value)) return "wmv"
  // MPEG program stream pack header, or an elementary video sequence header.
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && (bytes[3] === 0xba || bytes[3] === 0xb3)) return "mpg"
  // MPEG transport stream: a sync byte every 188 bytes (192 for M2TS).
  if (bytes.length >= 377 && bytes[0] === 0x47 && bytes[188] === 0x47) return "ts"
  if (bytes.length >= 385 && bytes[4] === 0x47 && bytes[196] === 0x47) return "ts"
  // ISO/QuickTime files Mediabunny rejected (unusual brands, old QuickTime atoms).
  if (["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(ascii(bytes, 4, 4))) return "mov"
  // Matroska/WebM EBML header.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "mkv"
  if (ascii(bytes, 0, 4) === "OggS") return "ogg"
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "wav"
  if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "mp3"
  if (ascii(bytes, 0, 4) === "fLaC") return "flac"
  // Animated GIFs: ffmpeg reads them as video (GIF to MP4).
  if (ascii(bytes, 0, 4) === "GIF8") return "gif"
  if (ascii(bytes, 0, 4) === "FORM" && ascii(bytes, 8, 4) === "AIFF") return "aiff"
  return null
}

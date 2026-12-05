/**
 * Image formats, file names and sizes for the image tools. Plain functions only, so the worker, the pages and
 * the Node tests share them.
 */

/** Formats a browser canvas can save. JPEG and PNG always work; WebP and AVIF are checked per browser. */
export type OutputFormat = "jpeg" | "png" | "webp" | "avif"

/** What a file really is, from its first bytes rather than its name. */
export type SniffedFormat = OutputFormat | "gif" | "bmp" | "heic" | "tiff" | "svg" | "ico" | "unknown"

export const OUTPUT_FORMATS: OutputFormat[] = ["jpeg", "png", "webp", "avif"]

export const FORMAT_LABEL: Record<SniffedFormat, string> = {
  jpeg: "JPG", png: "PNG", webp: "WebP", avif: "AVIF", gif: "GIF", bmp: "BMP", heic: "HEIC", tiff: "TIFF", svg: "SVG", ico: "ICO", unknown: "Unknown",
}

export const MIME: Record<OutputFormat, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif" }

const EXTENSION: Record<OutputFormat, string> = { jpeg: "jpg", png: "png", webp: "webp", avif: "avif" }

/** Lossy formats take a quality setting; PNG ignores it. */
export const isLossy = (format: OutputFormat) => format !== "png"

/** Judged by its name and type, as added: browsers can't write GIFs, so an animated one ends up a still image. */
export const isGif = (file: { name: string; type: string }) => file.type === "image/gif" || /\.gif$/i.test(file.name)

/** Said under "Save as" when a GIF is in the list, so losing its animation isn't a surprise. */
export const gifNote = (format: OutputFormat | "keep") => `GIFs are saved as a still ${format === "keep" ? "PNG" : FORMAT_LABEL[format]} of their first frame; animation isn’t kept.`

/** File picker filter: every image, plus the extensions some systems don't tag as images. */
export const IMAGE_ACCEPT = "image/*,.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp,.heic,.heif,.tif,.tiff"

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length))

/** Reads the format from the file's signature. Names and MIME types lie (a .jpg that is really a PNG is common). */
export function sniffFormat(bytes: Uint8Array): SniffedFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg"
  if (bytes.length >= 8 && ascii(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "png"
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp"
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) return "gif"
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === "BM") return "bmp"
  if (bytes.length >= 4 && (ascii(bytes, 0, 4) === "II*\0" || ascii(bytes, 0, 4) === "MM\0*")) return "tiff"
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return "ico"
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    // ISO media: the major brand, then compatible brands, say whether it's AVIF or HEIC.
    const size = Math.min(bytes.length, ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0 || 32)
    const brands: string[] = [ascii(bytes, 8, 4)]
    for (let offset = 16; offset + 4 <= size; offset += 4) brands.push(ascii(bytes, offset, 4))
    if (brands.some((brand) => brand === "avif" || brand === "avis")) return "avif"
    if (brands.some((brand) => ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand))) return "heic"
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart().toLowerCase()
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg"
  return "unknown"
}

/**
 * The format to save in when the user keeps the original's. GIF, BMP, TIFF and ICO can't be written by a
 * browser, so they become lossless PNG; formats this browser can't encode fall back to PNG too.
 */
export function keepFormat(input: SniffedFormat, encodable: ReadonlySet<OutputFormat>): OutputFormat {
  if ((input === "jpeg" || input === "png" || input === "webp" || input === "avif") && encodable.has(input)) return input
  if (input === "jpeg" || input === "heic") return "jpeg"
  return "png"
}

/** "Holiday photo.JPG" → "Holiday photo". */
export function stemOf(name: string) {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf(".")
  return (dot > 0 ? base.slice(0, dot) : base) || "image"
}

/** "photo.png" + "compressed" + webp → "photo-compressed.webp". */
export function outputName(name: string, suffix: string, format: OutputFormat) {
  return `${stemOf(name)}${suffix ? `-${suffix}` : ""}.${EXTENSION[format]}`
}

/** Names for files in one ZIP: repeats get " (2)", " (3)"…, compared without regard to case. */
export function uniqueNames(names: string[]) {
  const taken = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf(".")
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ""
    let candidate = name
    for (let count = 2; taken.has(candidate.toLowerCase()); count++) candidate = `${stem} (${count})${extension}`
    taken.add(candidate.toLowerCase())
    return candidate
  })
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`
}

/** "−42%" when smaller, "+8%" when bigger. */
export function sizeChange(before: number, after: number) {
  if (!before) return "0%"
  const change = Math.round(((after - before) / before) * 100)
  return change < 0 ? `−${Math.abs(change)}%` : `+${change}%`
}

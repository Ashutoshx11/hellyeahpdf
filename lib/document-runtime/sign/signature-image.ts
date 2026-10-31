// Making signature pictures in the browser: typed in a handwriting font, drawn, or from a photo.
// Every picture is trimmed to its ink and saved as a PNG with a transparent background.

import { inkBounds, liftFromPaper } from "./signature-pixels.ts"

export const SIGNATURE_FONTS = [
  { family: "Dancing Script", label: "Flowing" },
  { family: "Caveat", label: "Handwritten" },
] as const
export type SignatureFont = (typeof SIGNATURE_FONTS)[number]["family"]

export const INK_COLOURS = [
  { value: "#111827", label: "Black" },
  { value: "#1d3fae", label: "Blue" },
] as const

export type SignaturePicture = { png: Blob; width: number; height: number }

/** Crops a canvas to its ink, with a little room around it, and saves it as a PNG. */
export async function trimmedPng(canvas: HTMLCanvasElement): Promise<SignaturePicture | null> {
  const context = canvas.getContext("2d")!
  const bounds = inkBounds(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
  if (!bounds) return null
  const pad = Math.round(Math.max(bounds.width, bounds.height) * 0.03) + 2
  const out = document.createElement("canvas")
  out.width = bounds.width + pad * 2
  out.height = bounds.height + pad * 2
  out.getContext("2d")!.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, pad, pad, bounds.width, bounds.height)
  const png = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"))
  return png ? { png, width: out.width, height: out.height } : null
}

/** A name written in a handwriting font. The font is served from this site and loaded before drawing. */
export async function typedSignature(text: string, family: SignatureFont, colour: string) {
  const size = 160
  const font = `${size}px "${family}"`
  await document.fonts.load(font, text)
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")!
  context.font = font
  canvas.width = Math.ceil(context.measureText(text).width + size)
  canvas.height = Math.ceil(size * 1.8)
  context.font = font
  context.fillStyle = colour
  context.textBaseline = "middle"
  context.fillText(text, size / 2, canvas.height / 2)
  return trimmedPng(canvas)
}

/** A photo or scan of a signature: shrunk to a sensible size and, optionally, lifted off its paper. */
export async function uploadedSignature(file: File, removePaper: boolean) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That picture couldn’t be opened. Use a PNG or JPG.") })
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext("2d")!
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  if (removePaper) {
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    liftFromPaper(image.data)
    context.putImageData(image, 0, 0)
  }
  return trimmedPng(canvas)
}

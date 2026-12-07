import { boardToFile, visible, type Board } from "../model/board"
import { boardSvg, type Theme } from "../model/render"
import { inkPath } from "./ink"

/** The board as an SVG file, or null when it's empty. */
export function exportSvg(board: Board, theme: Theme): Blob | null {
  const result = boardSvg(visible(board), theme, { ink: inkPath })
  return result ? new Blob([result.svg], { type: "image/svg+xml" }) : null
}

/** The board as a PNG at `scale` (2 = sharp on high-density screens), or null when it's empty. */
export async function exportPng(board: Board, theme: Theme, scale = 2): Promise<Blob | null> {
  const result = boardSvg(visible(board), theme, { ink: inkPath })
  if (!result) return null
  // Browsers cap canvas size; a huge board is drawn smaller rather than failing.
  const largest = Math.max(result.box.w, result.box.h) * scale
  const fit = largest > 12_000 ? 12_000 / largest : 1
  const width = Math.max(1, Math.round(result.box.w * scale * fit))
  const height = Math.max(1, Math.round(result.box.h * scale * fit))
  const url = URL.createObjectURL(new Blob([result.svg], { type: "image/svg+xml" }))
  try {
    const image = new Image()
    image.decoding = "async"
    image.src = url
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("This browser can’t draw images right now.")
    context.drawImage(image, 0, 0, width, height)
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function exportBoardFile(board: Board): Blob {
  return new Blob([boardToFile(board)], { type: "application/json" })
}

/**
 * Reading files into the media bin. Videos and sound are probed by the media engine (in its worker) and get a
 * thumbnail from its frames job; images are measured and shrunk to a thumbnail on the page. Files stay local.
 */

import { MediaEngine } from "@/lib/media/engine"
import { isUserFacing, MediaCancelledError } from "@/lib/media/model/errors"

import { newId, type Asset } from "../model/document"
import { describeProbe, guessKind, imageType } from "../model/media"

export type Imported = { asset: Asset; blob: Blob; thumbnail: Blob | null }

async function imageThumbnail(source: ImageBitmap) {
  const scale = Math.min(1, 192 / source.width, 192 / source.height)
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)))
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.75 })
}

/** A still from a video (a quarter of the way in, at most 1 s), from the engine. */
export async function videoThumbnail(engine: MediaEngine, blob: Blob, duration: number) {
  try {
    const { frames } = await engine.run(blob, { kind: "frames", timestamps: [Math.min(1, duration / 4)], format: "jpeg", quality: 0.7, maxWidth: 192 })
    return frames[0]?.blob ?? null
  } catch (error) {
    if (error instanceof MediaCancelledError) throw error
    return null
  }
}

/** Reads files one at a time. Files that can't be used are listed with the reason; the rest come back ready for the bin. */
export async function importFiles(files: File[], engine: MediaEngine, onEach: (item: Imported) => void) {
  const failed: string[] = []
  for (const file of files) {
    if (!file.size) { failed.push(`${file.name}: the file is empty`); continue }
    const guess = guessKind(file)
    if (!guess) { failed.push(`${file.name}: not a video, sound or image file the editor takes`); continue }
    try {
      if (guess === "image") {
        const type = imageType(file)!
        const blob = file.type === type ? file : new Blob([file], { type })
        const bitmap = await createImageBitmap(blob).catch(() => null)
        if (!bitmap) { failed.push(`${file.name}: the image couldn’t be opened`); continue }
        const thumbnail = await imageThumbnail(bitmap).catch(() => null)
        const asset: Asset = { id: newId("media"), name: file.name, type, kind: "image", size: blob.size, duration: 0, width: bitmap.width, height: bitmap.height, hasAudio: false }
        bitmap.close()
        onEach({ asset, blob, thumbnail })
        continue
      }
      const { probe } = await engine.run(file, { kind: "probe" })
      const described = describeProbe(file.name, probe)
      if ("error" in described) { failed.push(described.error); continue }
      const blob = file.type === described.type ? file : new Blob([file], { type: described.type })
      const asset: Asset = { id: newId("media"), name: file.name, size: blob.size, ...described }
      const thumbnail = described.kind === "video" ? await videoThumbnail(engine, blob, described.duration) : null
      onEach({ asset, blob, thumbnail })
    } catch (error) {
      if (error instanceof MediaCancelledError) break
      failed.push(`${file.name}: ${isUserFacing(error) && error instanceof Error ? error.message : "it couldn’t be read"}`)
    }
  }
  return failed
}

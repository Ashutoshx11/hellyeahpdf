/** Saving a design to a `.hyimage` project file and opening one (format in model/project.ts and docs/image-editor.md). */

import type { EditorDocument } from "../model/document.ts"
import { PROJECT_FILE, ProjectError, assetPath, parseProject, serializeProject, usedAssets } from "../model/project.ts"

export async function packProject(doc: EditorDocument, blobs: Map<string, Blob>): Promise<Blob> {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file(PROJECT_FILE, serializeProject(doc))
  for (const id of usedAssets(doc)) {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError("An image in this design is missing, so the project couldn’t be saved.")
    // Images are already compressed; storing them is faster and no bigger.
    zip.file(assetPath(id), blob, { compression: "STORE" })
  }
  return zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "DEFLATE" })
}

export async function unpackProject(file: Blob): Promise<{ doc: EditorDocument; blobs: Map<string, Blob> }> {
  const { default: JSZip } = await import("jszip")
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new ProjectError("This file isn’t an Image Editor project (.hyimage).")
  }
  const entry = zip.file(PROJECT_FILE)
  if (!entry) throw new ProjectError("This file isn’t an Image Editor project: it has no project.json.")
  const doc = parseProject(await entry.async("string"))
  const blobs = new Map<string, Blob>()
  for (const id of usedAssets(doc)) {
    const image = zip.file(assetPath(id))
    if (!image) throw new ProjectError("An image this project uses is missing from the file.")
    blobs.set(id, new Blob([await image.async("arraybuffer")], { type: doc.assets[id].type }))
  }
  return { doc, blobs }
}

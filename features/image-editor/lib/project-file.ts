/** Saving a design to a `.hyimage` project file and opening one (format in model/project.ts and docs/image-editor.md). */

import { openZipProject, packZipProject } from "@/lib/projects/zip-project"

import type { EditorDocument } from "../model/document"
import { ProjectError, assetPath, parseProject, serializeProject, usedAssets } from "../model/project"

export async function packProject(doc: EditorDocument, blobs: Map<string, Blob>): Promise<Blob> {
  const files = usedAssets(doc).map((id) => {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError("An image in this design is missing, so the project couldn’t be saved.")
    return { path: assetPath(id), blob }
  })
  return packZipProject(serializeProject(doc), files)
}

export async function unpackProject(file: Blob): Promise<{ doc: EditorDocument; blobs: Map<string, Blob> }> {
  const zip = await openZipProject(file, {
    notZip: "This file isn’t an Image Editor project (.hyimage).",
    noProject: "This file isn’t an Image Editor project: it has no project.json.",
  })
  const doc = parseProject(zip.json)
  const blobs = new Map<string, Blob>()
  for (const id of usedAssets(doc)) {
    const image = await zip.file(assetPath(id), doc.assets[id].type)
    if (!image) throw new ProjectError("An image this project uses is missing from the file.")
    blobs.set(id, image)
  }
  return { doc, blobs }
}

/** Saving a project to a `.hyvideo` file and opening one (format in model/project.ts and docs/video-editor.md). */

import type { VideoProject } from "../model/document.ts"
import { PROJECT_FILE, ProjectError, mediaPath, parseProject, serializeProject } from "../model/project.ts"

export async function packProject(doc: VideoProject, blobs: Map<string, Blob>): Promise<Blob> {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file(PROJECT_FILE, serializeProject(doc))
  for (const [id, asset] of Object.entries(doc.assets)) {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError(`“${asset.name}” is missing, so the project couldn’t be saved.`)
    // Media is already compressed: stored as it is, which is as small and much faster.
    zip.file(mediaPath(id), blob, { compression: "STORE", binary: true })
  }
  return zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "DEFLATE", streamFiles: true })
}

export async function unpackProject(file: Blob): Promise<{ doc: VideoProject; blobs: Map<string, Blob> }> {
  const { default: JSZip } = await import("jszip")
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new ProjectError("This file isn’t a Video Editor project (.hyvideo), or it’s damaged.")
  }
  const entry = zip.file(PROJECT_FILE)
  if (!entry) throw new ProjectError("This file isn’t a Video Editor project: it has no project.json.")
  const doc = parseProject(await entry.async("string"))
  const blobs = new Map<string, Blob>()
  for (const [id, asset] of Object.entries(doc.assets)) {
    const media = zip.file(mediaPath(id))
    if (!media) throw new ProjectError(`“${asset.name}” is missing from the project file.`)
    let bytes: Blob
    try {
      bytes = await media.async("blob")
    } catch {
      throw new ProjectError(`“${asset.name}” in the project file is damaged.`)
    }
    if (bytes.size !== asset.size) throw new ProjectError(`“${asset.name}” in the project file is damaged (its size doesn’t match).`)
    blobs.set(id, new Blob([bytes], { type: asset.type }))
  }
  return { doc, blobs }
}

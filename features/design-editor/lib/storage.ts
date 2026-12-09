/**
 * Autosave and project files. The open design is kept in this browser's IndexedDB (the document as data, each picture
 * as a Blob), so a reload brings it back; "Keep files after reload" in the app's settings switches that off. A
 * `.hydesign` file is a ZIP of project.json and the pictures (model/project.ts). Nothing leaves the device.
 *
 * A short list of recent designs (name, size, when) is kept in localStorage for the sidebar.
 */

import { createProjectStore } from "@/lib/projects/blob-store"
import { openZipProject, packZipProject } from "@/lib/projects/zip-project"

import { usedAssets, type DesignDocument } from "../model/document"
import { ProjectError, assetPath, parseDocument, parseProject, serializeProject } from "../model/project"

const store = createProjectStore<DesignDocument>({ name: "hell-yeah-design-editor", parse: parseDocument, assetIds: usedAssets })

export const loadSaved = store.load
export const save = store.save
export const clearSaved = store.clear

export async function packProject(doc: DesignDocument, blobs: Map<string, Blob>): Promise<Blob> {
  const files = usedAssets(doc).map((id) => {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError("A picture in this design is missing, so the project couldn’t be saved.")
    return { path: assetPath(id), blob }
  })
  return packZipProject(serializeProject(doc), files)
}

export async function unpackProject(file: Blob): Promise<{ doc: DesignDocument; blobs: Map<string, Blob> }> {
  const zip = await openZipProject(file, {
    notZip: "This file isn’t a Screenshot Editor project (.hydesign).",
    noProject: "This file isn’t a Screenshot Editor project: it has no project.json.",
  })
  const doc = parseProject(zip.json)
  const blobs = new Map<string, Blob>()
  for (const id of usedAssets(doc)) {
    const picture = await zip.file(assetPath(id), doc.assets[id].type)
    if (!picture) throw new ProjectError("A picture this project uses is missing from the file.")
    blobs.set(id, picture)
  }
  return { doc, blobs }
}

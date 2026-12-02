/**
 * Keeping the episode: autosave to this browser's IndexedDB (the document as data, each recording as a Blob) and
 * `.hypodcast` project files (a ZIP; format in model/project.ts and docs/podcast-editor.md). Both use the shared
 * project helpers in lib/projects.
 */

import { createProjectStore } from "@/lib/projects/blob-store"
import { openZipProject, packZipProject } from "@/lib/projects/zip-project"

import { usedAssets, type PodcastDocument } from "../model/document"
import { mediaPath, parseDocument, parseProject, ProjectError, serializeProject } from "../model/project"

export const autosave = createProjectStore<PodcastDocument>({ name: "hell-yeah-podcast-editor", parse: parseDocument, assetIds: usedAssets })

export async function packProject(doc: PodcastDocument, blobs: Map<string, Blob>): Promise<Blob> {
  const files = usedAssets(doc).map((id) => {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError(`The recording “${doc.assets[id].name}” is missing, so the project couldn’t be saved.`)
    return { path: mediaPath(id), blob }
  })
  return packZipProject(serializeProject(doc), files)
}

/**
 * Opens a project file. Everything is checked before anything is shown: the document (model/project.ts), and that
 * every recording is in the file at the size the document says. Whether each one decodes is checked when it's read.
 */
export async function unpackProject(file: Blob): Promise<{ doc: PodcastDocument; blobs: Map<string, Blob> }> {
  const zip = await openZipProject(file, {
    notZip: "This file isn’t a Podcast Editor project (.hypodcast), or it’s damaged.",
    noProject: "This file isn’t a Podcast Editor project: it has no readable project.json.",
  })
  const doc = parseProject(zip.json)
  const blobs = new Map<string, Blob>()
  for (const id of usedAssets(doc)) {
    const info = doc.assets[id]
    const blob = await zip.file(mediaPath(id), info.type)
    if (!blob) throw new ProjectError(`This project is damaged: the recording “${info.name}” is missing from the file or can’t be read.`)
    if (blob.size !== info.bytes) throw new ProjectError(`This project is damaged: the recording “${info.name}” isn’t the size it should be.`)
    blobs.set(id, blob)
  }
  return { doc, blobs }
}

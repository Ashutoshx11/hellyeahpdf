/** Saving a project to a `.hyscreen` file and opening one (format in model/parse.ts and docs/screen-recorder.md). */

import { openZipProject, packZipProject, ZipProjectError } from "@/lib/projects/zip-project"

import { parseProject, ProjectError, serializeProject } from "../model/parse"
import type { ScreenProject } from "../model/project"
import { clipSourceList } from "../model/takes"

const mediaPath = (id: string) => `media/${id}`

/** Every file the project uses (each take's recordings, the music and the images), once each. */
function files(doc: ScreenProject) {
  const sources = [doc.sources.screen, doc.sources.camera, doc.sources.mic, ...clipSourceList(doc)].filter((source) => source !== null)
  const list = [...sources.map((source) => ({ id: source.id, name: source.name, type: source.type, size: source.size })), ...(doc.music ? [doc.music.file] : []), ...Object.values(doc.images)]
  return list.filter((item, index) => list.findIndex((other) => other.id === item.id) === index)
}

export async function packProject(doc: ScreenProject, blobs: Map<string, Blob>): Promise<Blob> {
  return packZipProject(serializeProject(doc), files(doc).map((file) => {
    const blob = blobs.get(file.id)
    if (!blob) throw new ProjectError(`“${file.name}” is missing, so the project couldn’t be saved.`)
    return { path: mediaPath(file.id), blob }
  }))
}

export async function unpackProject(file: Blob): Promise<{ doc: ScreenProject; blobs: Map<string, Blob> }> {
  try {
    const opened = await openZipProject(file, {
      notZip: "This file isn’t a Screen Recorder project (.hyscreen), or it’s damaged.",
      noProject: "This file isn’t a Screen Recorder project: it has no project.json.",
    })
    const doc = parseProject(opened.json)
    const blobs = new Map<string, Blob>()
    for (const item of files(doc)) {
      const blob = await opened.file(mediaPath(item.id), item.type)
      if (!blob) throw new ProjectError(`“${item.name}” is missing from the project file, or damaged.`)
      if (blob.size !== item.size) throw new ProjectError(`“${item.name}” in the project file is damaged (its size doesn’t match).`)
      blobs.set(item.id, blob)
    }
    return { doc, blobs }
  } catch (error) {
    if (error instanceof ZipProjectError) throw new ProjectError(error.message)
    throw error
  }
}

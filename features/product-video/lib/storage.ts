/**
 * Autosave (IndexedDB, honouring "Keep files after reload") and `.hylaunch` project files: a ZIP with project.json
 * and the media it uses. Animated Typography autosaves the same way and saves `.hylaunch` files too (with its own
 * kind inside), so either tool can tell a file that belongs to the other.
 */

import { createProjectStore } from "@/lib/projects/blob-store"
import { openZipProject, packZipProject, ZipProjectError } from "@/lib/projects/zip-project"
import { usedMedia, type LaunchProject, type MotionDocument, type TypographyProject } from "@/lib/motion/project"

import { parseLaunch, parseTypography, ProjectError, serialize } from "../model/parse"

export const launchAutosave = createProjectStore<LaunchProject>({ name: "hell-yeah-launch-video", parse: parseLaunch, assetIds: usedMedia })
export const typographyAutosave = createProjectStore<TypographyProject>({ name: "hell-yeah-animated-typography", parse: parseTypography, assetIds: usedMedia })

const mediaPath = (id: string) => `media/${id}`

export async function packProject(doc: MotionDocument, blobs: Map<string, Blob>): Promise<Blob> {
  const ids = usedMedia(doc)
  const media = Object.fromEntries(ids.map((id) => [id, doc.media[id]]))
  return packZipProject(serialize({ ...doc, media } as MotionDocument), ids.map((id) => {
    const blob = blobs.get(id)
    if (!blob) throw new ProjectError(`“${doc.media[id]?.name ?? id}” is missing, so the project couldn’t be saved.`)
    return { path: mediaPath(id), blob }
  }))
}

export async function unpackProject<D extends MotionDocument>(file: Blob, parse: (raw: unknown) => D): Promise<{ doc: D; blobs: Map<string, Blob> }> {
  try {
    const opened = await openZipProject(file, {
      notZip: "This file isn’t a .hylaunch project, or it’s damaged.",
      noProject: "This file isn’t a .hylaunch project: it has no project.json.",
    })
    let raw: unknown
    try {
      raw = JSON.parse(opened.json)
    } catch {
      throw new ProjectError("This project file is damaged: its project.json can’t be read.")
    }
    const doc = parse(raw)
    const blobs = new Map<string, Blob>()
    for (const id of usedMedia(doc)) {
      const asset = doc.media[id]
      const blob = await opened.file(mediaPath(id), asset.type)
      if (!blob) throw new ProjectError(`“${asset.name}” is missing from the project file, or damaged.`)
      blobs.set(id, blob)
    }
    return { doc, blobs }
  } catch (error) {
    if (error instanceof ZipProjectError) throw new ProjectError(error.message)
    throw error
  }
}

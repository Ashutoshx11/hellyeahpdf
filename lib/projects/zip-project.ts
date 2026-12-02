/**
 * Project files: a ZIP holding `project.json` and the media it uses, each under its own path. The editors own
 * what's in project.json and check it (refusing a damaged file with a reason); this only packs and unpacks.
 * JSZip is loaded when a project is saved or opened, not with the page.
 */

export const PROJECT_JSON = "project.json"

export class ZipProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

/** Already-compressed media is stored as it is (faster and no bigger); project.json is deflated. */
export async function packZipProject(json: string, files: { path: string; blob: Blob }[]): Promise<Blob> {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file(PROJECT_JSON, json)
  for (const file of files) zip.file(file.path, file.blob, { compression: "STORE" })
  return zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "DEFLATE" })
}

export type OpenedZipProject = {
  json: string
  /** A file in the project as a Blob of `type`, or null when it isn't there. */
  file: (path: string, type: string) => Promise<Blob | null>
}

/** How an editor words the refusals: a file that isn't a ZIP, and a ZIP with no (readable) project.json. */
export type ZipProjectMessages = { notZip: string; noProject: string }

/** Opens a project ZIP, or throws ZipProjectError with the editor's own words. */
export async function openZipProject(file: Blob, messages: ZipProjectMessages): Promise<OpenedZipProject> {
  const { default: JSZip } = await import("jszip")
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new ZipProjectError(messages.notZip)
  }
  const entry = zip.file(PROJECT_JSON)
  if (!entry) throw new ZipProjectError(messages.noProject)
  let json: string
  try {
    json = await entry.async("string")
  } catch {
    throw new ZipProjectError(messages.noProject)
  }
  return {
    json,
    file: async (path, type) => {
      const media = zip.file(path)
      if (!media) return null
      try {
        return new Blob([await media.async("arraybuffer")], { type })
      } catch {
        // A damaged entry (bad checksum or compression) reads as missing; the editor words the refusal.
        return null
      }
    },
  }
}

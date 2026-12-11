// A LaTeX project: main.tex (kept as text) and the files beside it (kept as bytes), by path inside the project.
// Plain data, so it is tested in Node.

export type ProjectFile = { name: string; bytes: Uint8Array }

export const MAIN = "main.tex"
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_PROJECT_BYTES = 40 * 1024 * 1024
export const MAX_PROJECT_FILES = 300

/** Files people edit as text. Everything else (pictures, fonts) is kept as it was added. */
const TEXT_EXTENSIONS = new Set(["tex", "ltx", "latex", "bib", "bst", "sty", "cls", "def", "cfg", "clo", "fd", "bbx", "cbx", "lbx", "ist", "txt", "csv", "dat", "md", "tikz"])
/** What TeX can use from a project: text files, pictures (PDF, PNG, JPG) and fonts for XeLaTeX. */
const OTHER_EXTENSIONS = new Set(["png", "jpg", "jpeg", "pdf", "otf", "ttf"])

export const extensionOf = (path: string) => (path.includes(".") ? path.slice(path.lastIndexOf(".") + 1).toLowerCase() : "")
export const baseNameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1)
export const stemOf = (name: string) => name.replace(/\.[^./]+$/, "").trim()
export const isTextPath = (path: string) => TEXT_EXTENSIONS.has(extensionOf(path))
export const isProjectPath = (path: string) => TEXT_EXTENSIONS.has(extensionOf(path)) || OTHER_EXTENSIONS.has(extensionOf(path))
export const isPicturePath = (path: string) => ["png", "jpg", "jpeg", "pdf"].includes(extensionOf(path))

/** A tidy path inside the project: forward slashes, no leading slash, no "." or ".." parts, no control characters. */
export function cleanPath(path: string) {
  return path.replaceAll("\\", "/").split("/")
    .map((part) => part.replace(/[\u0000-\u001f:*?"<>|]/g, "").trim())
    .filter((part) => part && part !== "." && part !== "..")
    .join("/")
}

/** A file name for downloads: no path separators or characters that file systems refuse. */
export const safeStem = (name: string) => stemOf(baseNameOf(name)).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").slice(0, 120) || "document"

const decoder = new TextDecoder()
const encoder = new TextEncoder()
export const textOf = (file: ProjectFile) => decoder.decode(file.bytes)
export const bytesOf = (text: string) => encoder.encode(text)

/** A file looks like text when its first few KB hold no NUL bytes. */
export function looksLikeText(bytes: Uint8Array) {
  return !bytes.subarray(0, 8192).includes(0)
}

/** Adds or replaces files by path; returns the new list and what was turned away, with a reason. */
export function addProjectFiles(existing: ProjectFile[], incoming: ProjectFile[]) {
  const rejected: Array<{ name: string; reason: string }> = []
  const next = [...existing]
  for (const file of incoming) {
    const name = cleanPath(file.name)
    if (!name || name === MAIN) { rejected.push({ name: file.name, reason: "main.tex is the editor" }); continue }
    if (!isProjectPath(name)) { rejected.push({ name: file.name, reason: "not a file TeX uses" }); continue }
    if (file.bytes.length > MAX_FILE_BYTES) { rejected.push({ name: file.name, reason: "over 10 MB" }); continue }
    if (isTextPath(name) && !looksLikeText(file.bytes)) { rejected.push({ name: file.name, reason: "not a text file" }); continue }
    const at = next.findIndex((item) => item.name === name)
    if (at >= 0) next[at] = { name, bytes: file.bytes }
    else next.push({ name, bytes: file.bytes })
  }
  const total = next.reduce((sum, file) => sum + file.bytes.length, 0)
  if (total > MAX_PROJECT_BYTES) return { files: existing, rejected: incoming.map((file) => ({ name: file.name, reason: "the project would be over 40 MB" })) }
  if (next.length > MAX_PROJECT_FILES) return { files: existing, rejected: incoming.map((file) => ({ name: file.name, reason: `a project holds up to ${MAX_PROJECT_FILES} files` })) }
  return { files: next.sort((a, b) => a.name.localeCompare(b.name)), rejected }
}

const hasDocumentClass = (text: string) => /^[^%\n]*\\documentclass/m.test(text)

/**
 * Picks the main file of an unpacked project (an Overleaf download, say): main.tex if it is a document, else the
 * only .tex file with \documentclass, preferring one at the top level. Returns null if there isn't one.
 */
export function mainFileOf(files: Array<{ name: string; text?: string }>) {
  const documents = files.filter((file) => extensionOf(file.name) === "tex" && file.text !== undefined && hasDocumentClass(file.text))
  if (!documents.length) return null
  const byDepth = [...documents].sort((a, b) => a.name.split("/").length - b.name.split("/").length || Number(baseNameOf(b.name) === MAIN) - Number(baseNameOf(a.name) === MAIN) || a.name.localeCompare(b.name))
  return byDepth[0].name
}

/**
 * Turns unpacked files into this editor's project: the main file becomes main.tex, and if it sat in a folder, that
 * folder becomes the project's top (so its relative paths still work). Folders a ZIP tool adds (__MACOSX) and
 * hidden files are dropped.
 */
export function projectFromFiles(files: ProjectFile[]) {
  const usable = files
    .map((file) => ({ ...file, name: cleanPath(file.name) }))
    .filter((file) => file.name && !file.name.split("/").some((part) => part.startsWith(".") || part === "__MACOSX"))
  const withText = usable.map((file) => ({ name: file.name, text: isTextPath(file.name) && looksLikeText(file.bytes) ? textOf(file) : undefined }))
  const main = mainFileOf(withText)
  if (!main) return null
  // A ZIP of one folder puts everything under it, main file included: make that folder the top.
  const folder = main.includes("/") ? `${main.slice(0, main.lastIndexOf("/"))}/` : ""
  const rest = usable
    .filter((file) => file.name !== main)
    .map((file) => ({ ...file, name: folder && file.name.startsWith(folder) ? file.name.slice(folder.length) : file.name }))
  const { files: added, rejected } = addProjectFiles([], rest)
  const mainFile = usable.find((file) => file.name === main)!
  return { source: textOf(mainFile), name: safeStem(baseNameOf(main)), files: added, rejected }
}

/** How to use an added file from main.tex, for the file list. */
export function usageOf(name: string) {
  const extension = extensionOf(name)
  const stem = stemOf(name)
  if (isPicturePath(name)) return `\\includegraphics{${name}}`
  if (extension === "bib") return `\\bibliography{${stem}} or \\addbibresource{${name}}`
  if (extension === "sty") return `\\usepackage{${stemOf(baseNameOf(name))}}`
  if (extension === "cls") return `\\documentclass{${stemOf(baseNameOf(name))}}`
  if (extension === "tex") return `\\input{${stem}}`
  if (extension === "otf" || extension === "ttf") return `\\setmainfont{${baseNameOf(name)}} (XeLaTeX)`
  return name
}

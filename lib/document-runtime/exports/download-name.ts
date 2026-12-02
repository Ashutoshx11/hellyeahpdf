const ASK_KEY = "hell-yeah-pdf-ask-file-name"
const CHANGED = "hell-yeah-pdf-ask-file-name-changed"
const MAX_STEM = 150

/** On unless switched off, so people can name a file without first finding the setting. */
export function asksForFileName() {
  try { return window.localStorage.getItem(ASK_KEY) !== "0" } catch { return true }
}

export function subscribeToAskFileName(callback: () => void) {
  window.addEventListener(CHANGED, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(CHANGED, callback)
    window.removeEventListener("storage", callback)
  }
}

export function setAsksForFileName(enabled: boolean) {
  try {
    if (enabled) window.localStorage.removeItem(ASK_KEY)
    else window.localStorage.setItem(ASK_KEY, "0")
  } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(CHANGED))
}

/** Splits a file name into the part people edit and the extension they can't. */
export function splitFileName(name: string) {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" }
}

/** Final file name for what the user typed: the suggested extension is kept and unsafe characters become "-". */
export function namedFile(typed: string, suggested: string) {
  const { extension } = splitFileName(suggested)
  let stem = typed.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, "-").trim()
  if (extension && stem.toLowerCase().endsWith(extension.toLowerCase())) stem = stem.slice(0, -extension.length)
  stem = stem.replace(/^[. ]+|[. ]+$/g, "").slice(0, MAX_STEM).replace(/[. ]+$/, "")
  return stem ? stem + extension : suggested
}

/** Shows the naming dialog and calls `save` with the final name from inside the user's click. */
export type DownloadNamer = (suggested: string, save: (fileName: string) => void) => void

let namer: DownloadNamer | null = null

export function registerDownloadNamer(next: DownloadNamer) {
  namer = next
  return () => { if (namer === next) namer = null }
}

/** Runs `save` now, or once the user has named the file when the setting is on and a dialog is mounted. */
export function nameDownload(suggested: string, save: (fileName: string) => void) {
  if (namer && asksForFileName()) namer(suggested, save)
  else save(suggested)
}

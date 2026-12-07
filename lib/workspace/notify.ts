/**
 * Toasts from code that doesn't render anything (downloads, file reading). The app's toaster (Sonner, mounted once
 * in the root layout) plugs itself in here on start; until then, and in unit tests, every call does nothing.
 * Keeping Sonner out of this module keeps it importable from plain TypeScript and workers' callers alike.
 */

export type NotifyOptions = { id?: string | number; description?: string; duration?: number }
type Show = (title: string, options?: NotifyOptions) => string | number

export type Notifier = {
  success: Show
  error: Show
  info: Show
  loading: Show
  dismiss: (id?: string | number) => void
}

let sink: Notifier | null = null

/** Called by the toaster when it mounts, and with null when it unmounts. */
export function setNotifier(next: Notifier | null) {
  sink = next
}

export const notify: Notifier = {
  success: (title, options) => sink?.success(title, options) ?? "",
  error: (title, options) => sink?.error(title, options) ?? "",
  info: (title, options) => sink?.info(title, options) ?? "",
  loading: (title, options) => sink?.loading(title, options) ?? "",
  dismiss: (id) => sink?.dismiss(id),
}

/** "2.4 MB", "830 KB", "512 bytes": short, for a toast's second line. */
export function shortSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

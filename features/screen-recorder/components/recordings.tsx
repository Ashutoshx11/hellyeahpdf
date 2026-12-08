"use client"

import * as React from "react"
import { FolderOpen, History, LoaderCircle, Save, Trash2, X } from "lucide-react"

import { formatBytes } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import { assetIds, makeId, type ScreenProject } from "../model/project"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { deleteProject, listProjects, loadProject, saveProject, storageEstimate, type SavedProject } from "../lib/library"
import type { ScreenPlayer } from "../lib/player"
import { discardTake, unfinishedTakes, type RecoveredTake } from "../lib/takes"
import { clock, softButton } from "./ui"

type Row = { kind: "project"; item: SavedProject } | { kind: "take"; item: RecoveredTake }

function Thumbnail({ blob }: { blob: Blob | null }) {
  const url = React.useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return (
    <span className="flex aspect-video w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-foreground/[0.06] @md:w-28">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL */}
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <History className="size-4 text-muted-foreground" aria-hidden="true" />}
    </span>
  )
}

/**
 * Recordings: the projects saved in this browser (open or delete them), unfinished takes a crash or reload left
 * behind, and how much of the browser's storage is in use.
 */
export function RecordingsDialog({ editor, doc, player, onClose, onOpened }: { editor: ScreenEditor; doc: ScreenProject | null; player: ScreenPlayer | null; onClose: () => void; onOpened: (name: string) => void }) {
  const [projects, setProjects] = React.useState<SavedProject[] | null>(null)
  const [takes, setTakes] = React.useState<RecoveredTake[]>([])
  const [estimate, setEstimate] = React.useState<{ usage: number; quota: number } | null>(null)
  const [confirming, setConfirming] = React.useState<string | null>(null)
  const [working, setWorking] = React.useState<string | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const dialog = React.useRef<HTMLDivElement>(null)

  const read = () => Promise.all([listProjects().catch(() => []), unfinishedTakes(), storageEstimate()])
  const show = ([list, open, used]: Awaited<ReturnType<typeof read>>) => {
    setProjects(list)
    setTakes(open)
    setEstimate(used)
  }
  const refresh = async () => show(await read())

  React.useEffect(() => {
    let live = true
    void read().then((found) => { if (live) show(found) })
    return () => { live = false }
    // Once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  React.useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    return () => opener?.focus({ preventScroll: true })
  }, [])

  // Escape closes (or cancels a delete), wherever the focus is: a button disabled while saving drops it to the page.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || working) return
      event.stopPropagation()
      event.preventDefault()
      if (confirming) setConfirming(null)
      else onClose()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [working, confirming, onClose])

  async function run(label: string, work: () => Promise<void>) {
    setWorking(label)
    setMessage(null)
    try {
      await work()
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : `${label} failed.`, error: true })
    } finally {
      setWorking(null)
    }
  }

  const save = () => run("Saving", async () => {
    if (!doc) return
    const id = doc.libraryId ?? makeId()
    const saved = doc.libraryId ? doc : { ...doc, libraryId: id }
    await saveProject(id, saved, editor.media.all(), await player?.snapshot().catch(() => null) ?? null)
    if (!doc.libraryId) editor.commit((value) => ({ ...value, libraryId: id }))
    setMessage({ text: `Saved “${doc.name}” to Recordings.` })
    await refresh()
  })

  const open = (item: SavedProject) => run("Opening", async () => {
    const { doc: opened, blobs } = await loadProject(item.id)
    editor.start({ ...opened, libraryId: item.id }, blobs)
    onOpened(item.name)
  })

  const remove = (row: Row) => run("Deleting", async () => {
    if (row.kind === "project") await deleteProject(row.item.id)
    else await discardTake(row.item.meta.id)
    setConfirming(null)
    await refresh()
  })

  const rows: Row[] = [...(projects ?? []).map((item) => ({ kind: "project" as const, item })), ...takes.map((item) => ({ kind: "take" as const, item }))]
  const libraryBytes = (projects ?? []).reduce((sum, item) => sum + item.bytes, 0) + takes.reduce((sum, item) => sum + item.bytes, 0)
  const currentBytes = doc ? assetIds(doc).reduce((sum, id) => sum + (editor.media.get(id)?.size ?? 0), 0) : 0

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget && !working) onClose() }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label="Recordings" tabIndex={-1} data-testid="recordings"
        className="flex max-h-[min(100svh,720px)] w-full max-w-xl flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-border px-5 py-2">
          <h2 className="text-[13px] font-semibold">Recordings</h2>
          <span className="text-[11px] text-muted-foreground">saved in this browser</span>
          <button type="button" className="-mr-2 ml-auto flex size-11 @4xl:size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" aria-label="Close recordings" disabled={Boolean(working)} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>

        <div className="space-y-2 border-b border-border px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground" data-testid="storage-used">
            <span>Recordings use <span className="font-medium text-foreground tabular-nums">{formatBytes(libraryBytes)}</span>{doc ? <> · this project <span className="font-medium text-foreground tabular-nums">{formatBytes(currentBytes)}</span></> : null}</span>
            {estimate && estimate.quota > 0 && <span className="tabular-nums">Browser storage: {formatBytes(estimate.usage)} of {formatBytes(estimate.quota)} used</span>}
          </div>
          {estimate && estimate.quota > 0 && (
            <div className="h-1 overflow-hidden rounded-full bg-foreground/10" role="meter" aria-label="Browser storage used" aria-valuemin={0} aria-valuemax={estimate.quota} aria-valuenow={estimate.usage}>
              <div className="h-full rounded-full bg-foreground/70" style={{ width: `${Math.max(1, Math.min(100, (estimate.usage / estimate.quota) * 100))}%` }} />
            </div>
          )}
          {doc && (
            <button type="button" className={cn(softButton, "w-full")} disabled={Boolean(working)} onClick={() => void save()} data-testid="save-to-recordings">
              {working === "Saving" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Save className="size-3.5" aria-hidden="true" />}
              {doc.libraryId ? `Update “${doc.name}” in Recordings` : `Save “${doc.name}” to Recordings`}
            </button>
          )}
          {message && <p className={cn("text-[11px]", message.error ? "text-destructive" : "text-muted-foreground")} role={message.error ? "alert" : "status"}>{message.text}</p>}
        </div>

        <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto" aria-label="Saved recordings" aria-busy={projects === null}>
          {projects === null && <li className="flex items-center gap-2 px-5 py-6 text-[12px] text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> Reading this browser’s storage…</li>}
          {projects !== null && !rows.length && <li className="px-5 py-8 text-center text-[12px] text-muted-foreground" data-testid="recordings-empty">Nothing saved yet. Save the open project here to come back to it later.</li>}
          {rows.map((row) => {
            const key = row.kind === "project" ? row.item.id : `take-${row.item.meta.id}`
            const name = row.kind === "project" ? row.item.name : "Unfinished take"
            const when = new Date(row.kind === "project" ? row.item.savedAt : row.item.meta.startedAt)
            const details = row.kind === "project"
              ? `${clock(row.item.duration)} · ${row.item.takes} take${row.item.takes === 1 ? "" : "s"} · ${formatBytes(row.item.bytes)}`
              : `Left by a crash or reload · ${formatBytes(row.item.bytes)}`
            return (
              <li key={key} className="flex items-center gap-3 px-5 py-3" data-testid="recording-row" data-kind={row.kind}>
                <Thumbnail blob={row.kind === "project" ? row.item.thumbnail : null} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium" data-testid="recording-name">{name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground tabular-nums">{when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                  <span className="block truncate text-[11px] text-muted-foreground tabular-nums">{details}</span>
                </span>
                {confirming === key ? (
                  <span className="flex shrink-0 items-center gap-1" role="group" aria-label={`Delete ${name}?`}>
                    <span className="hidden text-[11px] text-muted-foreground @md:inline">Delete for good?</span>
                    <button type="button" className="h-11 rounded-lg bg-red-600 px-3 text-[11px] font-semibold text-white outline-none hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" disabled={Boolean(working)} onClick={() => void remove(row)} data-testid="confirm-delete">Delete</button>
                    <button type="button" className="h-11 rounded-lg px-3 text-[11px] font-medium text-muted-foreground outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" onClick={() => setConfirming(null)}>Keep</button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1">
                    {row.kind === "project" && <button type="button" className={softButton} disabled={Boolean(working)} onClick={() => void open(row.item)} aria-label={`Open ${name}`}><FolderOpen className="size-3.5" aria-hidden="true" /><span className="hidden @md:inline">Open</span></button>}
                    <button type="button" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-red-500/10 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-red-400 @4xl:size-8" disabled={Boolean(working)} onClick={() => setConfirming(key)} aria-label={`Delete ${name}`} data-testid="delete-recording"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, Copy, Pencil, Plus, ScanLine, Trash2, X } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ToolCard } from "@/components/registry/tool-card"
import { ActionButton } from "@/components/ui/action-button"
import { PageContainer, PageHeader, SectionHeading, toolGridClassName } from "@/components/workspace/page-layout"
import { categories, getStudio, studioTools, type StudioId } from "@/lib/registry"
import { BUILDER_PATH, builderLinks, NODE_CATALOG, TEMPLATES } from "@/lib/workflow/catalog"
import { readStore, subscribeToWorkflows, summarizeSaved, WORKFLOW_KEYS, workflowsSnapshot, writeStore, type SavedSummary } from "@/lib/workflow/library"

import { duplicateSaved, loadSaved, removeSaved, renameSaved, upsertSaved } from "../model/storage"

const stores = () => ({ saved: readStore(WORKFLOW_KEYS.saved), listRecipes: readStore(WORKFLOW_KEYS.listRecipes), scanRecipes: readStore(WORKFLOW_KEYS.scanRecipes) })
const withoutId = (raw: string | null, id: string) => {
  try {
    const list = JSON.parse(raw ?? "[]")
    return JSON.stringify(Array.isArray(list) ? list.filter((item) => !(item && typeof item === "object" && item.id === id)) : [])
  } catch {
    return "[]"
  }
}

/** A template's card art: a document for ones that work on PDFs, photos for image-only ones, a flow otherwise. */
function templateStudio(template: (typeof TEMPLATES)[number]): StudioId {
  const outputs = template.nodes.map((node) => NODE_CATALOG[node.kind].output)
  if (outputs.includes("pdf")) return "pdf"
  return outputs.every((output) => output === "image" || output === null) ? "image" : "workflow"
}

const sourceNote: Record<SavedSummary["source"], string> = { graph: "Workflow", list: "From the earlier list builder", scan: "Scan recipe" }

function savedWhen(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) || date.getTime() === 0 ? null : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

/** Workflow Studio's home: your saved workflows, templates to start from, and the studio's tools. */
export function WorkflowStudioPage() {
  const router = useRouter()
  const studio = getStudio("workflow")
  const snapshot = React.useSyncExternalStore(subscribeToWorkflows, workflowsSnapshot, () => "")
  const saved = React.useMemo(() => summarizeSaved(snapshot), [snapshot])
  const [renaming, setRenaming] = React.useState<{ id: string; name: string } | null>(null)
  const [confirming, setConfirming] = React.useState<string | null>(null)
  const [message, setMessage] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)
  const tools = studioTools("workflow", { includePlanned: true })
  const groups = categories.map((category) => ({ category, tools: tools.filter((tool) => tool.category === category.id) })).filter((group) => group.tools.length)

  function report(ok: boolean, text: string) {
    setMessage(ok ? { tone: "info", text } : { tone: "error", text: "This browser couldn’t save that. Its storage may be full or turned off." })
  }

  /** Older recipes become node workflows when changed; the original record is left as it was. */
  function asGraph(item: SavedSummary) {
    const loaded = loadSaved(stores(), item.id)
    if ("error" in loaded) { setMessage({ tone: "error", text: loaded.error }); return null }
    return loaded.graph
  }

  function rename(item: SavedSummary, name: string) {
    setRenaming(null)
    if (!name.trim() || name.trim() === item.name) return
    if (item.source === "graph") {
      const raw = renameSaved(readStore(WORKFLOW_KEYS.saved), item.id, name)
      if (raw) report(writeStore(WORKFLOW_KEYS.saved, raw), `Renamed to “${name.trim()}”.`)
      return
    }
    const graph = asGraph(item)
    if (!graph) return
    const result = upsertSaved(readStore(WORKFLOW_KEYS.saved), { ...graph, name })
    if ("error" in result) return setMessage({ tone: "error", text: result.error })
    report(writeStore(WORKFLOW_KEYS.saved, result.raw), `Renamed to “${result.graph.name}”.`)
  }

  function duplicate(item: SavedSummary) {
    if (item.source === "graph") {
      const raw = duplicateSaved(readStore(WORKFLOW_KEYS.saved), item.id)
      if (raw && typeof raw === "object") return setMessage({ tone: "error", text: raw.error })
      if (raw) report(writeStore(WORKFLOW_KEYS.saved, raw), `Made a copy of “${item.name}”.`)
      return
    }
    const graph = asGraph(item)
    if (!graph) return
    const result = upsertSaved(readStore(WORKFLOW_KEYS.saved), { ...graph, id: crypto.randomUUID(), name: `${item.name} copy` })
    if ("error" in result) return setMessage({ tone: "error", text: result.error })
    report(writeStore(WORKFLOW_KEYS.saved, result.raw), `Made a copy of “${item.name}”.`)
  }

  function remove(item: SavedSummary) {
    setConfirming(null)
    const ok = item.source === "graph" ? writeStore(WORKFLOW_KEYS.saved, removeSaved(readStore(WORKFLOW_KEYS.saved), item.id))
      : item.source === "list" ? writeStore(WORKFLOW_KEYS.listRecipes, withoutId(readStore(WORKFLOW_KEYS.listRecipes), item.id))
        : writeStore(WORKFLOW_KEYS.scanRecipes, withoutId(readStore(WORKFLOW_KEYS.scanRecipes), item.id.slice(5)))
    report(ok, `Deleted “${item.name}”.`)
  }

  function startScanning(item: SavedSummary) {
    try {
      const recipe = JSON.parse(readStore(WORKFLOW_KEYS.scanRecipes) ?? "[]").find((entry: { id?: string }) => `scan:${entry.id}` === item.id)
      if (!recipe) return
      window.localStorage.setItem(WORKFLOW_KEYS.activeScan, JSON.stringify({ name: recipe.name, steps: recipe.steps }))
      router.push("/tools/scan-document")
    } catch {
      setMessage({ tone: "error", text: "This browser couldn’t hand the recipe to Scan Document." })
    }
  }

  return (
    <PageContainer>
      <PageHeader eyebrow={<><RegistryIcon name={studio.icon} className="size-3.5" /> Studio</>} title={studio.name} description={studio.description}>
        <div className="flex shrink-0 flex-wrap gap-2">
          <ActionButton tone="secondary" size="md" onClick={() => router.push(BUILDER_PATH)}>Open builder</ActionButton>
          <ActionButton size="md" onClick={() => router.push(builderLinks.new())}><Plus className="size-3.5" aria-hidden="true" /> New workflow</ActionButton>
        </div>
      </PageHeader>

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mt-6 flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs ${message.tone === "error" ? "border-[var(--wf-fail)]/40 text-[var(--wf-fail)]" : "border-border text-muted-foreground"}`}>
          <span className="min-w-0 flex-1">{message.text}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setMessage(null)} className="opacity-60 hover:opacity-100"><X className="size-3.5" aria-hidden="true" /></button>
        </p>
      )}

      <div className="mt-12 space-y-14">
        <section aria-labelledby="saved-heading">
          <SectionHeading id="saved-heading" title="Your workflows" count={saved.length} note={`${saved.length} saved`} />
          {saved.length ? (
            <ul className={toolGridClassName}>
              {saved.map((item) => {
                const when = savedWhen(item.savedAt)
                return (
                  <li key={item.id} className="placeholder-panel flex min-h-36 flex-col rounded-2xl p-4" data-testid="saved-workflow">
                    {renaming?.id === item.id ? (
                      <form className="flex items-center gap-1.5" onSubmit={(event) => { event.preventDefault(); rename(item, renaming.name) }}>
                        <input autoFocus aria-label={`New name for ${item.name}`} value={renaming.name} maxLength={120} onChange={(event) => setRenaming({ id: item.id, name: event.target.value })}
                          onKeyDown={(event) => { if (event.key === "Escape") setRenaming(null) }}
                          className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background/60 px-2 text-sm font-semibold outline-none focus:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30" />
                        <button type="submit" aria-label="Save name" className="flex size-8 items-center justify-center rounded-full hover:bg-accent"><Check className="size-4" aria-hidden="true" /></button>
                        <button type="button" aria-label="Cancel renaming" onClick={() => setRenaming(null)} className="flex size-8 items-center justify-center rounded-full hover:bg-accent"><X className="size-4" aria-hidden="true" /></button>
                      </form>
                    ) : (
                      <Link href={builderLinks.open(item.id)} className="truncate text-sm font-semibold text-foreground hover:underline">{item.name}</Link>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {sourceNote[item.source]} · {item.steps} {item.source === "graph" ? "node" : "step"}{item.steps === 1 ? "" : "s"}{when ? ` · ${when}` : ""}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
                      <ActionButton size="sm" onClick={() => router.push(builderLinks.open(item.id))} aria-label={`Open ${item.name}`}>Open</ActionButton>
                      {item.source === "scan" && <ActionButton tone="secondary" size="sm" onClick={() => startScanning(item)}><ScanLine className="size-3.5" aria-hidden="true" /> Start scanning</ActionButton>}
                      <span className="ml-auto flex items-center gap-0.5">
                        {confirming === item.id ? (
                          <>
                            <span className="px-1 text-[11px] text-muted-foreground">Delete?</span>
                            <button type="button" onClick={() => remove(item)} className="h-7 rounded-full px-2.5 text-[11px] font-medium text-[var(--wf-fail)] hover:bg-accent" aria-label={`Confirm delete ${item.name}`}>Delete</button>
                            <button type="button" onClick={() => setConfirming(null)} className="h-7 rounded-full px-2.5 text-[11px] hover:bg-accent">Keep</button>
                          </>
                        ) : (
                          <>
                            <IconButton label={`Rename ${item.name}`} onClick={() => setRenaming({ id: item.id, name: item.name })}><Pencil className="size-3.5" aria-hidden="true" /></IconButton>
                            <IconButton label={`Duplicate ${item.name}`} onClick={() => duplicate(item)}><Copy className="size-3.5" aria-hidden="true" /></IconButton>
                            <IconButton label={`Delete ${item.name}`} onClick={() => setConfirming(item.id)}><Trash2 className="size-3.5" aria-hidden="true" /></IconButton>
                          </>
                        )}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="placeholder-panel flex flex-col items-start gap-3 rounded-2xl p-6 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">No saved workflows yet. Start from a template below or a blank canvas, then press Save in the builder. Everything is kept in this browser.</p>
              <ActionButton tone="secondary" size="sm" onClick={() => router.push(builderLinks.new())}><Plus className="size-3.5" aria-hidden="true" /> New workflow</ActionButton>
            </div>
          )}
        </section>

        <section aria-labelledby="templates-heading">
          <SectionHeading id="templates-heading" title="Templates" count={TEMPLATES.length} note={`${TEMPLATES.length} templates`} />
          <ul className={toolGridClassName}>
            {TEMPLATES.map((template) => (
              <li key={template.id}>
                <ToolCard name={template.name} description={template.description} icon={NODE_CATALOG[template.nodes[1].kind].icon} studio={templateStudio(template)} href={builderLinks.template(template.id)} />
              </li>
            ))}
          </ul>
        </section>

        {groups.map(({ category, tools: inCategory }) => {
          const working = inCategory.filter((tool) => tool.status === "available").length
          return (
            <section key={category.id} aria-labelledby={`${category.id}-heading`}>
              <SectionHeading id={`${category.id}-heading`} title={category.name} count={working} note={working ? undefined : "Planned"} />
              <ul className={toolGridClassName}>
                {inCategory.map((tool) => (
                  <li key={tool.id}>
                    <ToolCard name={tool.name} description={tool.description} icon={tool.icon} href={tool.status === "available" ? tool.route : undefined} planned={tool.status !== "available"} />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </PageContainer>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">{children}</button>
}

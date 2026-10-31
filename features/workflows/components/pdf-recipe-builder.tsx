"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  CircleDashed,
  Download,
  FileText,
  LoaderCircle,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  Upload,
} from "lucide-react"

import { documentError, validatePdfSources, type PdfJobRequest } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"

import {
  RECIPE_STEPS,
  parseRecipes,
  recipeProblems,
  removeRecipe,
  runRecipe,
  runSteps,
  slug,
  upsertRecipe,
  type LoadedRecipe,
  type PdfRecipe,
  type RecipeMode,
  type RecipeOperation,
  type RecipeOutput,
  type RecipeStep,
  type StepStatus,
} from "../model/pdf-recipe"

const storageKey = "hell-yeah-pdf-pdf-recipes"
const storageEvent = "hell-yeah-pdf-pdf-recipes-changed"

type EditableStep = { key: string; step: RecipeStep }
type SelectedPdf = { id: string; file: File; pageCount: number }

function subscribe(callback: () => void) {
  window.addEventListener(storageEvent, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(storageEvent, callback)
    window.removeEventListener("storage", callback)
  }
}

function readStorage() {
  try { return window.localStorage.getItem(storageKey) ?? "[]" } catch { return "[]" }
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

const editable = (step: RecipeStep): EditableStep => ({ key: crypto.randomUUID(), step })

export function PdfRecipeBuilder() {
  const [recipeId, setRecipeId] = React.useState<string | null>(null)
  const [name, setName] = React.useState("Clean up scans")
  const [mode, setMode] = React.useState<RecipeMode>("combine")
  const [steps, setSteps] = React.useState<EditableStep[]>(() => [editable(RECIPE_STEPS["pdf.rotate"].defaults), editable(RECIPE_STEPS["pdf.optimize"].defaults)])
  const [files, setFiles] = React.useState<SelectedPdf[]>([])
  const [statuses, setStatuses] = React.useState<Record<string, StepStatus>>({})
  const [outputs, setOutputs] = React.useState<RecipeOutput[] | null>(null)
  const [running, setRunning] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()
  const [notice, setNotice] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const cancelledRef = React.useRef(false)
  const stored = React.useSyncExternalStore(subscribe, readStorage, () => "[]")
  const savedRecipes = React.useMemo(() => parseRecipes(stored), [stored])

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const recipe: PdfRecipe = { schemaVersion: 1, id: recipeId ?? "draft", name, mode, steps: steps.map((item) => item.step), savedAt: new Date(0).toISOString() }
  const problems = recipeProblems(recipe, files.length ? files : null)
  const hasSplit = steps.some((item) => item.step.operation === "pdf.split")
  const showMerge = mode === "combine" && files.length > 1
  const mergeOffset = showMerge ? 1 : 0

  function edited() {
    if (running) return
    setOutputs(null)
    setStatuses({})
    setError(null)
    setNotice(null)
  }

  function updateStep(key: string, step: RecipeStep) {
    setSteps((current) => current.map((item) => item.key === key ? { ...item, step } : item))
    edited()
  }

  function moveStep(index: number, direction: -1 | 1) {
    setSteps((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    edited()
  }

  function addStep(operation: RecipeOperation) {
    setSteps((current) => [...current, editable(RECIPE_STEPS[operation].defaults)])
    edited()
  }

  async function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list).map((file) => ({ id: crypto.randomUUID(), file }))
    if (!incoming.length || running || reading) return
    edited()
    try {
      validatePdfSources([...files, ...incoming])
    } catch (caught) {
      return setError(documentError(caught).message)
    }
    setReading(true)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    const client = clientRef.current
    try {
      // Read now so broken files show up before a run, and locked ones are unlocked once, here.
      const outcome = await inspectAndUnlock((job) => client.run(job), incoming, askPassword)
      setFiles((current) => [...current, ...outcome.ready])
      const notes = [
        outcome.unlocked.length ? `Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}.` : "",
        outcome.skipped.length ? `Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password).` : "",
      ].filter(Boolean)
      if (notes.length) setNotice(notes.join(" "))
      if (outcome.failed.length) setError(outcome.failed.map((item) => item.error.message).join(" "))
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setReading(false)
    }
  }

  function moveFile(index: number, direction: -1 | 1) {
    setFiles((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    edited()
  }

  function save() {
    if (!name.trim()) return setError("Give the recipe a name before saving.")
    try {
      const id = recipeId ?? crypto.randomUUID()
      window.localStorage.setItem(storageKey, upsertRecipe(readStorage(), { ...recipe, id, savedAt: new Date().toISOString() }))
      window.dispatchEvent(new Event(storageEvent))
      setRecipeId(id)
      setError(null)
      setNotice(`Saved “${name.trim()}” on this device.`)
    } catch (caught) {
      setError(documentError(caught).message)
    }
  }

  function load(saved: LoadedRecipe) {
    if (running) return
    setRecipeId(saved.id)
    setName(saved.name)
    setMode(saved.mode)
    setSteps(saved.steps.map(editable))
    edited()
    setNotice(saved.droppedSteps
      ? `Loaded “${saved.name}”. ${saved.droppedSteps} step${saved.droppedSteps === 1 ? " isn’t" : "s aren’t"} supported here and ${saved.droppedSteps === 1 ? "was" : "were"} left out.`
      : `Loaded “${saved.name}”.`)
  }

  function remove(saved: LoadedRecipe) {
    window.localStorage.setItem(storageKey, removeRecipe(readStorage(), saved.id))
    window.dispatchEvent(new Event(storageEvent))
    if (saved.id === recipeId) setRecipeId(null)
  }

  async function run() {
    if (running || reading || problems.length || !files.length) return
    edited()
    setRunning(true)
    cancelledRef.current = false
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    const client = clientRef.current
    try {
      const results = await runRecipe(
        recipe,
        files,
        (request: PdfJobRequest) => client.run(request),
        (update) => setStatuses((current) => ({ ...current, [`${update.input}:${update.step}`]: update.status })),
        () => cancelledRef.current,
      )
      setOutputs(results)
      const done = results.filter((output) => output.artifact)
      if (results.length === 1 && done[0]?.artifact) downloadPdfArtifact(done[0].artifact.blob, done[0].artifact.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setRunning(false)
    }
  }

  function cancel() {
    cancelledRef.current = true
    clientRef.current?.cancel()
  }

  async function downloadAll() {
    const done = (outputs ?? []).flatMap((output) => output.artifact ? [output.artifact] : [])
    if (done.length === 1) return downloadPdfArtifact(done[0].blob, done[0].fileName)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    try {
      const sources = done.map((artifact) => ({ id: crypto.randomUUID(), file: new File([artifact.blob], artifact.fileName, { type: artifact.blob.type }) }))
      const result = await clientRef.current.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.zip", mode: "originals", sources })
      if ("artifact" in result) downloadPdfArtifact(result.artifact.blob, `${slug(name)}.zip`)
    } catch (caught) {
      setError(documentError(caught).message)
    }
  }

  const laneSteps = runSteps(recipe, files.length)
  const stepName = (index: number) => {
    const step = laneSteps[index]
    return step.operation === "pdf.merge" ? "Combine PDFs" : RECIPE_STEPS[step.operation as RecipeOperation]?.name ?? "Step"
  }

  return (
    <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      {passwordDialog}
      <div className="space-y-5">
        <section className="placeholder-panel rounded-3xl p-4 sm:p-6" aria-labelledby="recipe-steps-heading">
          <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
            <label className="block min-w-0 flex-1">
              <span className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Recipe name</span>
              <input value={name} maxLength={60} disabled={running} onChange={(event) => { setName(event.target.value); edited() }} placeholder="Name this recipe" className="mt-2 block w-full border-none bg-transparent text-xl font-semibold tracking-[-0.025em] text-foreground outline-none placeholder:text-muted-foreground/50" />
            </label>
            <Segmented label="Run on" value={mode} disabled={running} onChange={(value) => { setMode(value as RecipeMode); edited() }} options={[{ value: "combine", label: "Combined PDF" }, { value: "each", label: "Each PDF" }]} />
          </div>

          <h2 id="recipe-steps-heading" className="sr-only">Steps</h2>
          <ol className="mt-5 space-y-2">
            {showMerge && (
              <StepCard index={0} title="Combine PDFs" description="Your PDFs are merged top to bottom first." status={mode === "combine" ? statuses[`0:0`] : undefined} />
            )}
            {steps.map((item, index) => {
              const meta = RECIPE_STEPS[item.step.operation]
              return (
                <StepCard
                  key={item.key}
                  index={index + mergeOffset}
                  title={meta.name}
                  description={meta.description}
                  status={mode === "combine" ? statuses[`0:${index + mergeOffset}`] : undefined}
                  actions={
                    <>
                      <IconButton label={`Move ${meta.name} up`} icon={ArrowUp} disabled={running || index === 0} onClick={() => moveStep(index, -1)} />
                      <IconButton label={`Move ${meta.name} down`} icon={ArrowDown} disabled={running || index === steps.length - 1} onClick={() => moveStep(index, 1)} />
                      <IconButton label={`Remove ${meta.name}`} icon={Trash2} disabled={running} onClick={() => { setSteps((current) => current.filter((other) => other.key !== item.key)); edited() }} />
                    </>
                  }
                >
                  <StepOptions step={item.step} disabled={running} onChange={(step) => updateStep(item.key, step)} />
                </StepCard>
              )
            })}
          </ol>
          {!steps.length && <p className="mt-3 rounded-2xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">Add steps from the library.</p>}
        </section>

        <section className="placeholder-panel rounded-3xl p-4 sm:p-6" aria-labelledby="recipe-files-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="recipe-files-heading" className="text-sm font-medium">PDFs to run on</h2>
              <p className="mt-1 text-xs text-muted-foreground">{files.length ? `${files.length} PDF${files.length === 1 ? "" : "s"} · ${mode === "combine" ? "combined top to bottom" : "each processed on its own"}` : "Files are chosen each run and never saved with the recipe."}</p>
            </div>
            <button type="button" onClick={() => inputRef.current?.click()} disabled={running || reading} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-40">
              {reading ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />} {reading ? "Reading…" : "Add PDFs"}
            </button>
          </div>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" multiple onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />
          {files.length > 0 && (
            <ol className="mt-4 space-y-2">
              {files.map((item, index) => {
                const output = mode === "each" ? outputs?.[index] : undefined
                const laneStatus = mode === "each" ? laneSummary(index, laneSteps.length, statuses, stepName) : null
                return (
                  <li key={item.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-4" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.file.name}</span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">{item.pageCount} page{item.pageCount === 1 ? "" : "s"} · {formatBytes(item.file.size)}{laneStatus ? ` · ${laneStatus}` : ""}</span>
                    </span>
                    {output?.artifact && <IconButton label={`Download ${output.artifact.fileName}`} icon={Download} onClick={() => downloadPdfArtifact(output.artifact!.blob, output.artifact!.fileName)} />}
                    <IconButton label={`Move ${item.file.name} up`} icon={ArrowUp} disabled={running || index === 0} onClick={() => moveFile(index, -1)} />
                    <IconButton label={`Move ${item.file.name} down`} icon={ArrowDown} disabled={running || index === files.length - 1} onClick={() => moveFile(index, 1)} />
                    <IconButton label={`Remove ${item.file.name}`} icon={Trash2} disabled={running} onClick={() => { setFiles((current) => current.filter((other) => other.id !== item.id)); edited() }} />
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </div>

      <aside className="space-y-5">
        <section className="rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-labelledby="run-heading">
          <h2 id="run-heading" className="text-base font-semibold">Run</h2>
          {problems.length > 0 && files.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="Problems to fix before running">
              {problems.map((problem) => <li key={problem} className="flex gap-2 text-[11px] leading-4 text-amber-700 dark:text-amber-300"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{problem}</li>)}
            </ul>
          )}
          {running ? (
            <button type="button" onClick={cancel} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-accent">
              <Square className="size-3.5" aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button type="button" onClick={() => void run()} disabled={!files.length || reading || problems.length > 0} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
              <Play className="size-4" aria-hidden="true" /> {files.length ? "Run recipe" : "Add PDFs to run"}
            </button>
          )}
          <button type="button" onClick={save} disabled={running} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-accent disabled:opacity-40">
            <Save className="size-4" aria-hidden="true" /> {recipeId ? "Save changes" : "Save recipe"}
          </button>

          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {notice && !error && <p className="mt-3 flex gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" role="status"><Check className="mt-px size-3.5 shrink-0 text-primary" />{notice}</p>}
          {outputs && <RunResults outputs={outputs} files={files} stepName={stepName} onDownloadAll={() => void downloadAll()} />}
        </section>

        <section className="rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-labelledby="recipe-library-heading">
          <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Add a step</p>
          <h2 id="recipe-library-heading" className="mt-1 text-base font-semibold">Step library</h2>
          <div className="mt-4 space-y-1.5">
            {(Object.keys(RECIPE_STEPS) as RecipeOperation[]).map((operation) => {
              const meta = RECIPE_STEPS[operation]
              const blocked = meta.endsChain && (hasSplit || mode === "each")
              return (
                <button key={operation} type="button" disabled={running || blocked} onClick={() => addStep(operation)} title={blocked ? (mode === "each" ? "Not available when each PDF is processed separately" : "Already in the recipe") : undefined} className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-left hover:border-border hover:bg-accent disabled:pointer-events-none disabled:opacity-40">
                  <span className="min-w-0 flex-1"><span className="block text-xs font-medium">{meta.name}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{meta.description}</span></span>
                  <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              )
            })}
          </div>
        </section>

        <section className="rounded-3xl border border-border bg-card/50 p-5" aria-labelledby="saved-recipes-heading">
          <h2 id="saved-recipes-heading" className="text-sm font-semibold">Saved recipes</h2>
          {savedRecipes.length ? (
            <ul className="mt-3 space-y-2">
              {savedRecipes.map((saved) => (
                <li key={saved.id} className="flex items-center gap-2 rounded-xl border border-border bg-background/30 p-2">
                  <button type="button" onClick={() => load(saved)} disabled={running} className="min-w-0 flex-1 rounded-lg px-1 py-1 text-left hover:text-primary">
                    <span className="block truncate text-xs font-medium">{saved.name}</span>
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">{saved.steps.length} step{saved.steps.length === 1 ? "" : "s"} · {saved.mode === "combine" ? "combined" : "each PDF"}</span>
                  </button>
                  <IconButton label={`Delete ${saved.name}`} icon={Trash2} disabled={running} onClick={() => remove(saved)} />
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-xs leading-5 text-muted-foreground">Saved recipes stay in this browser. PDFs are never saved with them.</p>}
        </section>
      </aside>
    </div>
  )
}

function laneSummary(lane: number, count: number, statuses: Record<string, StepStatus>, stepName: (index: number) => string) {
  for (let step = 0; step < count; step += 1) {
    const status = statuses[`${lane}:${step}`]
    if (status === "running") return `${stepName(step)}…`
    if (status === "failed") return `failed at ${stepName(step)}`
    if (status === "cancelled") return "cancelled"
  }
  return statuses[`${lane}:${count - 1}`] === "completed" ? "done" : null
}

function RunResults({ outputs, files, stepName, onDownloadAll }: { outputs: RecipeOutput[]; files: SelectedPdf[]; stepName: (index: number) => string; onDownloadAll: () => void }) {
  const done = outputs.filter((output) => output.artifact)
  const failed = outputs.filter((output) => output.error)
  return (
    <div className="mt-4 border-t border-border pt-4" role="status" aria-live="polite">
      <p className="text-xs font-medium">{done.length} of {outputs.length} finished{failed.length ? ` · ${failed.length} need${failed.length === 1 ? "s" : ""} attention` : ""}</p>
      <ul className="mt-2 space-y-1.5">
        {failed.map((output) => {
          const file = files.find((item) => item.id === output.inputIds[0])
          return <li key={output.inputIds.join()} className="text-[11px] leading-4 text-amber-700 dark:text-amber-300">{outputs.length > 1 && file ? `${file.file.name}: ` : ""}{output.error?.code === "CANCELLED" ? "Cancelled" : `${stepName(output.failedStep ?? 0)} failed`} — {output.error?.message}</li>
        })}
      </ul>
      {done.length > 0 && (
        <button type="button" onClick={onDownloadAll} className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-accent">
          <Download className="size-3.5" aria-hidden="true" /> {done.length === 1 ? `Download ${done[0].artifact!.fileName}` : `Download ${done.length} PDFs (ZIP)`}
        </button>
      )}
    </div>
  )
}

function StepCard({ index, title, description, status, actions, children }: { index: number; title: string; description: string; status?: StepStatus; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4" data-step-status={status ?? "idle"}>
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-[11px] font-semibold tabular-nums text-primary">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{description}</span>
        </span>
        {status && <StatusChip status={status} />}
        {actions && <span className="flex shrink-0 gap-0.5">{actions}</span>}
      </div>
      {children}
    </li>
  )
}

function StatusChip({ status }: { status: StepStatus }) {
  const label = { waiting: "Waiting", running: "Running", completed: "Done", failed: "Failed", cancelled: "Cancelled", skipped: "Skipped" }[status]
  const Icon = status === "running" ? LoaderCircle : status === "completed" ? Check : status === "failed" ? CircleAlert : CircleDashed
  return (
    <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${status === "failed" ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" : status === "completed" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
      <Icon className={`size-3 ${status === "running" ? "animate-spin" : ""}`} aria-hidden="true" />{label}
    </span>
  )
}

function StepOptions({ step, disabled, onChange }: { step: RecipeStep; disabled: boolean; onChange: (step: RecipeStep) => void }) {
  const wrap = (content: React.ReactNode) => <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pt-3 pl-11">{content}</div>
  switch (step.operation) {
    case "pdf.rotate":
      return wrap(<Segmented label="Clockwise" value={String(step.rotation)} disabled={disabled} onChange={(value) => onChange({ ...step, rotation: Number(value) as 90 | 180 | 270 })} options={[{ value: "90", label: "90°" }, { value: "180", label: "180°" }, { value: "270", label: "270°" }]} />)
    case "pdf.organize":
      return wrap(<TextField label="Page order" value={step.order} disabled={disabled} placeholder="3, 1-2" onChange={(order) => onChange({ ...step, order })} />)
    case "pdf.flip":
      return wrap(<Segmented label="Direction" value={step.direction} disabled={disabled} onChange={(value) => onChange({ ...step, direction: value as "horizontal" | "vertical" })} options={[{ value: "horizontal", label: "Horizontal" }, { value: "vertical", label: "Vertical" }]} />)
    case "pdf.crop":
      return wrap(<>
        <label className="block w-24"><span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Trim (mm)</span><input type="number" min={0} max={50} value={step.marginMm} disabled={disabled} onChange={(event) => onChange({ ...step, marginMm: Math.max(0, Math.min(50, Number(event.target.value) || 0)) })} className="mt-1.5 h-9 w-full rounded-xl border border-border bg-background/30 px-3 text-xs outline-none focus:border-primary" /></label>
        <Segmented label="Page size" value={step.pageSize} disabled={disabled} onChange={(value) => onChange({ ...step, pageSize: value as "original" | "a4" | "letter" })} options={[{ value: "original", label: "Keep" }, { value: "a4", label: "A4" }, { value: "letter", label: "Letter" }]} />
      </>)
    case "pdf.pages-per-sheet":
      return wrap(<Segmented label="Per sheet" value={String(step.perSheet)} disabled={disabled} onChange={(value) => onChange({ ...step, perSheet: Number(value) as 2 | 4 })} options={[{ value: "2", label: "2" }, { value: "4", label: "4" }]} />)
    case "pdf.split":
      return wrap(<>
        <Segmented label="Split" value={step.mode} disabled={disabled} onChange={(value) => onChange({ ...step, mode: value as "every" | "ranges" })} options={[{ value: "every", label: "Every page" }, { value: "ranges", label: "Ranges" }]} />
        {step.mode === "ranges" && <TextField label="Ranges" value={step.ranges} disabled={disabled} placeholder="1-3, 4-6" onChange={(ranges) => onChange({ ...step, ranges })} />}
      </>)
    case "pdf.optimize":
      // Recipes saved before levels existed have no level and keep their lossless behaviour.
      return wrap(<Segmented label="Level" value={step.level ?? "lossless"} disabled={disabled} onChange={(value) => onChange({ ...step, level: value as "lossless" | "balanced" | "strong" })} options={[{ value: "lossless", label: "Lossless" }, { value: "balanced", label: "Balanced" }, { value: "strong", label: "Strong" }]} />)
  }
}

function TextField({ label, value, placeholder, disabled, onChange }: { label: string; value: string; placeholder: string; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <label className="block min-w-40 flex-1">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <input value={value} placeholder={placeholder} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="mt-1.5 h-9 w-full rounded-xl border border-border bg-background/30 px-3 text-xs outline-none focus:border-primary" />
    </label>
  )
}

function Segmented({ label, value, options, disabled = false, onChange }: { label: string; value: string; options: { value: string; label: string }[]; disabled?: boolean; onChange: (value: string) => void }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-1.5 flex gap-1">
        {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`h-9 rounded-xl border px-3 text-[11px] font-medium disabled:opacity-50 ${value === option.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{option.label}</button>)}
      </div>
    </fieldset>
  )
}

function IconButton({ label, icon: Icon, disabled = false, onClick }: { label: string; icon: typeof Trash2; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-25">
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}

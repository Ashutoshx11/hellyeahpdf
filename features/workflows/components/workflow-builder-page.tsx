"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  FileDown,
  FileText,
  GripVertical,
  ImagePlus,
  Minimize2,
  Plus,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Workflow,
} from "lucide-react"

import { WorkflowCanvas } from "./workflow-canvas"

const storageKey = "hell-yeah-pdf-workflows"
const storageEvent = "hell-yeah-pdf-workflows-changed"

const stepLibrary = [
  { id: "capture", name: "Capture pages", description: "Use a camera or choose page images.", icon: Camera },
  { id: "import", name: "Import images", description: "Bring JPG, PNG, and WebP pages together.", icon: ImagePlus },
  { id: "rotate", name: "Review & rotate", description: "Check page order and orientation.", icon: RotateCw },
  { id: "grayscale", name: "Convert to grayscale", description: "Create a clean, neutral document look.", icon: Sparkles },
  { id: "compress", name: "Optimize file size", description: "Keep the finished document lightweight.", icon: Minimize2 },
  { id: "export", name: "Export PDF", description: "Download the finished pages as one PDF.", icon: FileDown },
] as const

type StepId = (typeof stepLibrary)[number]["id"]

type SavedWorkflow = {
  id: string
  name: string
  steps: StepId[]
  savedAt: string
}

const defaultSteps: StepId[] = ["capture", "rotate", "export"]

function subscribeToSavedWorkflows(callback: () => void) {
  window.addEventListener(storageEvent, callback)
  window.addEventListener("storage", callback)
  return () => {
    window.removeEventListener(storageEvent, callback)
    window.removeEventListener("storage", callback)
  }
}

function getSavedWorkflowsSnapshot() {
  return window.localStorage.getItem(storageKey) ?? "[]"
}

function getSavedWorkflowsServerSnapshot() {
  return "[]"
}

function parseSavedWorkflows(value: string): SavedWorkflow[] {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

type BuilderKind = "pdf" | "scan"

export function WorkflowBuilderPage() {
  const [kind, setKind] = React.useState<BuilderKind>("pdf")
  const tabs = (
    <div className="mt-5 inline-flex rounded-xl border border-border bg-card/60 p-1" role="tablist" aria-label="Recipe type">
      {([["pdf", "PDF workflow"], ["scan", "Scan recipe"]] as const).map(([value, label]) => (
        <button key={value} type="button" role="tab" aria-selected={kind === value} onClick={() => setKind(value)} className={`h-8 rounded-lg px-3 text-xs font-medium ${kind === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{label}</button>
      ))}
    </div>
  )
  if (kind === "scan") return <ScanRecipeBuilder tabs={tabs} />
  return (
    <div className="mx-auto min-h-full w-full max-w-[1440px] px-5 py-10 sm:px-7 md:py-16">
      <header className="border-b border-border pb-8">
        <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">Scan &amp; Workflow</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">Workflow Builder</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Connect steps on a canvas, then run them on any PDFs. Branch, merge and download several results at once; everything runs on this device.</p>
        {tabs}
      </header>
      <WorkflowCanvas />
    </div>
  )
}

/** The original scan recipe builder; its saved records and hand-off to the scanner are unchanged. */
function ScanRecipeBuilder({ tabs }: { tabs: React.ReactNode }) {
  const router = useRouter()
  const [name, setName] = React.useState("Paper to clean PDF")
  const [steps, setSteps] = React.useState<StepId[]>(defaultSteps)
  const [message, setMessage] = React.useState<string | null>(null)
  const savedSnapshot = React.useSyncExternalStore(
    subscribeToSavedWorkflows,
    getSavedWorkflowsSnapshot,
    getSavedWorkflowsServerSnapshot
  )
  const savedWorkflows = React.useMemo(() => parseSavedWorkflows(savedSnapshot), [savedSnapshot])

  const availableSteps = stepLibrary.filter((step) => !steps.includes(step.id))

  function addStep(id: StepId) {
    setSteps((current) => [...current, id])
    setMessage(null)
  }

  function moveStep(index: number, direction: -1 | 1) {
    setSteps((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  function removeStep(id: StepId) {
    setSteps((current) => current.filter((stepId) => stepId !== id))
    setMessage(null)
  }

  function saveWorkflow() {
    if (!name.trim() || !steps.length) {
      setMessage("Add a name and at least one step before saving.")
      return
    }

    const nextWorkflow: SavedWorkflow = {
      id: crypto.randomUUID(),
      name: name.trim(),
      steps,
      savedAt: new Date().toISOString(),
    }
    window.localStorage.setItem(storageKey, JSON.stringify([nextWorkflow, ...savedWorkflows].slice(0, 8)))
    window.dispatchEvent(new Event(storageEvent))
    setMessage("Workflow saved on this device.")
  }

  function loadWorkflow(workflow: SavedWorkflow) {
    setName(workflow.name)
    setSteps(workflow.steps.filter((id) => stepLibrary.some((step) => step.id === id)))
    setMessage(`Loaded “${workflow.name}”.`)
  }

  function deleteWorkflow(id: string) {
    window.localStorage.setItem(storageKey, JSON.stringify(savedWorkflows.filter((workflow) => workflow.id !== id)))
    window.dispatchEvent(new Event(storageEvent))
    setMessage("Saved workflow removed.")
  }

  function startWorkflow() {
    window.localStorage.setItem("hell-yeah-pdf-active-workflow", JSON.stringify({ name: name.trim(), steps }))
    router.push("/tools/scan-document")
  }

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">Scan &amp; Workflow</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">Workflow Builder</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">Arrange your repeatable document steps once, then keep the recipe on this device.</p>
          {tabs}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={saveWorkflow} className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-accent">
            <Save className="size-4" aria-hidden="true" /> Save
          </button>
          <button type="button" onClick={startWorkflow} disabled={!steps.length} className="flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-35">
            Start scanning <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="placeholder-panel rounded-3xl p-4 sm:p-6" aria-labelledby="workflow-heading">
          <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
            <label className="block min-w-0 flex-1">
              <span className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Workflow name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
                className="mt-2 block w-full border-none bg-transparent text-xl font-semibold tracking-[-0.025em] text-foreground outline-none placeholder:text-muted-foreground/50"
                placeholder="Name this workflow"
              />
            </label>
            <span className="w-fit rounded-full border border-border bg-background/40 px-2.5 py-1 text-[11px] text-muted-foreground">{steps.length} step{steps.length === 1 ? "" : "s"}</span>
          </div>

          <div className="mt-5" id="workflow-heading">
            {steps.length === 0 ? (
              <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Workflow className="size-5" /></span>
                <p className="mt-4 text-sm font-medium">Build from the step library</p>
                <p className="mt-2 max-w-xs text-xs leading-5 text-muted-foreground">Pick a step from the right. You can reorder everything afterward.</p>
              </div>
            ) : (
              <ol className="space-y-2">
                {steps.map((stepId, index) => {
                  const step = stepLibrary.find((item) => item.id === stepId)
                  if (!step) return null
                  return (
                    <li key={step.id} className="relative">
                      {index < steps.length - 1 && <span className="absolute top-[64px] left-[31px] h-4 w-px bg-border" aria-hidden="true" />}
                      <article className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
                        <GripVertical className="hidden size-4 shrink-0 text-muted-foreground/40 sm:block" aria-hidden="true" />
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <step.icon className="size-[18px]" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-medium text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
                            <h2 className="truncate text-sm font-medium">{step.name}</h2>
                          </div>
                          <p className="mt-1 truncate text-xs text-muted-foreground">{step.description}</p>
                        </div>
                        <div className="flex shrink-0 gap-0.5">
                          <StepAction label="Move up" icon={ArrowUp} disabled={index === 0} onClick={() => moveStep(index, -1)} />
                          <StepAction label="Move down" icon={ArrowDown} disabled={index === steps.length - 1} onClick={() => moveStep(index, 1)} />
                          <StepAction label="Remove" icon={Trash2} onClick={() => removeStep(step.id)} destructive />
                        </div>
                      </article>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>

          {message && (
            <div className="mt-5 flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5 text-xs text-muted-foreground" role="status">
              <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> {message}
            </div>
          )}
        </section>

        <aside className="space-y-5">
          <section className="rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-labelledby="step-library-heading">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Add an action</p>
                <h2 id="step-library-heading" className="mt-1 text-base font-semibold">Step library</h2>
              </div>
              <Plus className="size-4 text-primary" aria-hidden="true" />
            </div>
            <div className="mt-4 space-y-1.5">
              {availableSteps.length ? availableSteps.map((step) => (
                <button key={step.id} type="button" onClick={() => addStep(step.id)} className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-2.5 py-2.5 text-left hover:border-border hover:bg-accent">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/40 text-muted-foreground group-hover:text-primary">
                    <step.icon className="size-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 text-xs font-medium">{step.name}</span>
                  <Plus className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </button>
              )) : (
                <p className="rounded-xl bg-primary/[0.06] px-3 py-4 text-center text-xs text-muted-foreground">Every available step is in your workflow.</p>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-border bg-card/50 p-5" aria-labelledby="saved-workflows-heading">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary" aria-hidden="true" />
              <h2 id="saved-workflows-heading" className="text-sm font-semibold">Saved here</h2>
            </div>
            {savedWorkflows.length ? (
              <ul className="mt-3 space-y-2">
                {savedWorkflows.slice(0, 4).map((workflow) => (
                  <li key={workflow.id} className="flex items-center gap-2 rounded-xl border border-border bg-background/30 p-2">
                    <button type="button" onClick={() => loadWorkflow(workflow)} className="min-w-0 flex-1 rounded-lg px-1 py-1 text-left hover:text-primary">
                      <span className="block truncate text-xs font-medium">{workflow.name}</span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">{workflow.steps.length} steps</span>
                    </button>
                    <button type="button" onClick={() => deleteWorkflow(workflow.id)} aria-label={`Delete ${workflow.name}`} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Saved workflows stay in this browser, ready for next time.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

function StepAction({ label, icon: Icon, onClick, disabled = false, destructive = false }: {
  label: string
  icon: typeof ArrowUp
  onClick: () => void
  disabled?: boolean
  destructive?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-20 ${destructive ? "hover:bg-destructive/10 hover:text-destructive" : ""}`}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}

"use client"

import { CircleAlert, Copy, Download, FilePlus2, FolderOpen, LoaderCircle, Trash2, X } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ActionButton } from "@/components/ui/action-button"
import { DATA_TYPE_LABEL, NODE_CATALOG, NODE_CATEGORIES } from "@/lib/workflow/catalog"

import type { GraphProblem, WorkflowNode } from "../model/graph"
import { visibleFields } from "../model/nodes"
import type { NodeStatus, WorkflowOutput } from "../model/run"
import { FieldControl } from "./fields"
import { categoryColor, fileSummary, STATUS_LABEL } from "./node-card"

export type RunState = { status: NodeStatus; progress?: number; detail?: string; error?: string }

export function outputLabel(output: WorkflowOutput) {
  const single = !output.zip && output.files.length === 1
  const extension = single ? output.files[0].name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? "" : "zip"
  return `${output.fileName}${extension ? `.${extension}` : ""}`
}

/** Settings for the selected node: every field, its files, its last run, and its download. */
export function NodeInspector({ node, files, state, problem, output, disabled, reading, onOption, onPickFiles, onPickFolder, onRemoveFile, onDuplicate, onDelete, onDownload, onClose }: {
  node: WorkflowNode; files: File[]; state?: RunState; problem?: string; output?: WorkflowOutput; disabled: boolean; reading: boolean
  onOption: (key: string, value: unknown) => void; onPickFiles: () => void; onPickFolder: () => void; onRemoveFile: (index: number) => void
  onDuplicate: () => void; onDelete: () => void; onDownload: (output: WorkflowOutput) => void; onClose?: () => void
}) {
  const entry = NODE_CATALOG[node.kind]
  const category = NODE_CATEGORIES.find((item) => item.id === entry.category)!
  const isInput = entry.inputs.length === 0
  const fields = visibleFields(node.kind, node.options)
  const word = node.kind === "input-pdf" ? "PDFs" : node.kind === "input-images" ? "images" : "files"

  return (
    <div className="space-y-5" aria-label={`${entry.name} settings`}>
      <div className="flex items-start gap-3">
        <span className="relative flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-foreground/[0.04] text-foreground/80">
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-popover" style={{ background: categoryColor(category.id) }} aria-hidden="true" />
          <RegistryIcon name={entry.icon} className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10.5px] font-medium tracking-[0.06em] text-muted-foreground uppercase">{category.name}</p>
          <h2 className="truncate text-sm font-semibold text-foreground">{entry.name}</h2>
        </div>
        {onClose && <button type="button" onClick={onClose} aria-label="Close settings" className="flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden="true" /></button>}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{entry.description}</p>
      <dl className="flex flex-wrap gap-1.5 text-[10.5px]">
        {entry.inputs.map((socket) => (
          <div key={socket.id} className="rounded-md border border-border bg-foreground/[0.03] px-1.5 py-0.5 text-muted-foreground"><dt className="sr-only">Takes</dt><dd>{entry.inputs.length > 1 ? `${socket.label}: ` : "Takes "}{socket.accepts === "any" ? "any files" : socket.accepts.map((type) => DATA_TYPE_LABEL[type]).join(" or ")}{socket.many ? ", several" : ""}</dd></div>
        ))}
        <div className="rounded-md border border-border bg-foreground/[0.03] px-1.5 py-0.5 text-muted-foreground"><dt className="sr-only">Gives</dt><dd>{entry.output ? `Gives ${DATA_TYPE_LABEL[entry.output]}` : "Downloads the result"}</dd></div>
      </dl>

      {isInput && (
        <div className="space-y-2">
          <ActionButton tone="secondary" size="md" className="w-full" disabled={disabled || reading} onClick={onPickFiles}>
            {reading ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <FilePlus2 className="size-3.5" aria-hidden="true" />}
            {reading ? "Reading…" : `Choose ${word}`}
          </ActionButton>
          <ActionButton tone="secondary" size="md" className="w-full" disabled={disabled || reading} onClick={onPickFolder}>
            <FolderOpen className="size-3.5" aria-hidden="true" /> Choose a folder
          </ActionButton>
          <p className="text-[11px] text-muted-foreground">{fileSummary(node.kind, files)}</p>
          {files.length > 0 && (
            <ol className="max-h-56 space-y-1 overflow-y-auto">
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-lg bg-background/60 px-2.5 py-1.5 text-[11px]">
                  <span className="min-w-0 flex-1 truncate">{index + 1}. {file.name}</span>
                  <button type="button" aria-label={`Remove ${file.name}`} disabled={disabled} onClick={() => onRemoveFile(index)} className="text-muted-foreground hover:text-foreground disabled:opacity-40"><X className="size-3" aria-hidden="true" /></button>
                </li>
              ))}
            </ol>
          )}
          <p className="text-[10.5px] leading-4 text-muted-foreground">Files stay on this device. They’re kept with this workflow until you remove them, never in a saved or exported copy.</p>
        </div>
      )}

      {fields.length > 0 && (
        <div className="space-y-3.5">
          {fields.map((field) => <FieldControl key={field.key} field={field} options={node.options} disabled={disabled} idPrefix={`inspector-${node.id}`} onChange={onOption} />)}
        </div>
      )}
      {node.kind === "protect" && <p className="text-[10.5px] leading-4 text-muted-foreground">Passwords stay in this tab. They’re blanked whenever the workflow is saved or exported.</p>}

      {problem && <p className="flex gap-1.5 text-[11px] leading-4 text-[var(--wf-warn)]"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{problem}</p>}
      {state && (
        <p className={`text-[11px] leading-4 ${state.status === "failed" ? "text-[var(--wf-fail)]" : "text-muted-foreground"}`} role="status">
          {STATUS_LABEL[state.status]}{state.detail ? ` · ${state.detail}` : ""}{state.error ? ` — ${state.error}` : ""}
        </p>
      )}
      {output && (
        <ActionButton size="md" className="w-full" onClick={() => onDownload(output)}>
          <Download className="size-3.5" aria-hidden="true" /> Download {outputLabel(output)}
        </ActionButton>
      )}

      <div className="flex gap-2 border-t border-border pt-4">
        <ActionButton tone="secondary" size="sm" disabled={disabled} onClick={onDuplicate}><Copy className="size-3.5" aria-hidden="true" /> Duplicate</ActionButton>
        <ActionButton tone="secondary" size="sm" disabled={disabled} onClick={onDelete}><Trash2 className="size-3.5" aria-hidden="true" /> Delete node</ActionButton>
      </div>
    </div>
  )
}

/** With nothing selected: what's stopping a run, what failed, and the results to download. */
export function WorkflowOverview({ problems, failures, outputs, nodeCount, onDownload, onSelect }: {
  problems: GraphProblem[]; failures: Array<{ id: string; name: string; error: string }>; outputs: WorkflowOutput[]; nodeCount: number
  onDownload: (output: WorkflowOutput) => void; onSelect: (nodeId: string) => void
}) {
  return (
    <div className="space-y-5 text-xs">
      <div>
        <h2 className="text-sm font-semibold text-foreground">This workflow</h2>
        <p className="mt-1.5 leading-5 text-muted-foreground">{nodeCount ? "Select a node to change its settings or choose its files. Running happens entirely on this device." : "Add nodes from the list, then connect a node’s right dot to the next node’s left dot."}</p>
      </div>
      {problems.length > 0 && (
        <section aria-label="Before you run">
          <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Before you run</h3>
          <ul className="space-y-1.5">
            {problems.map((problem, index) => (
              <li key={index}>
                <button type="button" disabled={!problem.nodeId} onClick={() => problem.nodeId && onSelect(problem.nodeId)} className={`flex w-full gap-1.5 text-left text-[11px] leading-4 ${problem.severity === "error" ? "text-[var(--wf-warn)]" : "text-muted-foreground"} enabled:hover:underline`}>
                  <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{problem.message}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failures.length > 0 && (
        <ul className="space-y-1.5" aria-label="Failed steps">
          {failures.map((failure) => <li key={failure.id} className="text-[11px] leading-4 text-[var(--wf-fail)]">{failure.name} failed: {failure.error}</li>)}
        </ul>
      )}
      {outputs.length > 0 && (
        <section className="space-y-2 border-t border-border pt-4" aria-label="Results">
          <h3 className="text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Results</h3>
          {outputs.map((output) => (
            <ActionButton key={output.nodeId} tone="secondary" size="md" className="w-full" contentClassName="justify-start" onClick={() => onDownload(output)}>
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left">Download {outputLabel(output)}</span>
              <span className="text-[10px] text-muted-foreground">{output.files.length} file{output.files.length === 1 ? "" : "s"}</span>
            </ActionButton>
          ))}
        </section>
      )}
    </div>
  )
}

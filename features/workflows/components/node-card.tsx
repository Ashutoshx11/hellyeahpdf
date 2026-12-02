"use client"

import * as React from "react"
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { CircleAlert, FilePlus2 } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { DATA_TYPE_LABEL, NODE_CATALOG, type DataType, type InputSocket } from "@/lib/workflow/catalog"

import type { WorkflowNode } from "../model/graph"
import { visibleFields } from "../model/nodes"
import type { NodeStatus } from "../model/run"
import { FieldControl } from "./fields"

export type CardData = {
  node: WorkflowNode
  files: File[]
  status?: NodeStatus
  progress?: number
  detail?: string
  error?: string
  /** A problem that would stop the run, shown before running. */
  problem?: string
  warning?: string
  disabled: boolean
  onOption: (nodeId: string, key: string, value: unknown) => void
  onPickFiles: (nodeId: string) => void
}
export type CardNode = Node<CardData, "step">

export const categoryColor = (category: string) => `var(--wf-${category})`
export const typeColor = (type: DataType | "any") => `var(--wf-type-${type === "any" ? "file" : type})`
const socketType = (socket: InputSocket): DataType | "any" => socket.accepts === "any" ? "any" : socket.accepts[0]

export const STATUS_LABEL: Record<NodeStatus, string> = { waiting: "Waiting", running: "Running", completed: "Done", failed: "Failed", skipped: "Skipped", cancelled: "Cancelled" }
const statusColor: Partial<Record<NodeStatus, string>> = { running: "var(--wf-run)", completed: "var(--wf-ok)", failed: "var(--wf-fail)" }

export function fileSummary(kind: WorkflowNode["kind"], files: File[]) {
  const word = kind === "input-pdf" ? "PDF" : kind === "input-images" ? "image" : "file"
  return files.length ? `${files.length} ${word}${files.length === 1 ? "" : "s"}` : "No files yet"
}

const handleClass = "!size-3 !rounded-full !border-2 !border-card"

/** A node on the canvas: header with icon, name and status dot, typed sockets, and its main settings inline. */
export const NodeCard = React.memo(function NodeCard({ data, selected }: NodeProps<CardNode>) {
  const { node, status } = data
  const entry = NODE_CATALOG[node.kind]
  const inputs = entry.inputs
  const isInput = inputs.length === 0
  const fields = visibleFields(node.kind, node.options).filter((field) => field.inline)
  const failure = status === "failed" ? data.error : undefined
  const message = failure ?? data.problem
  const dot = status ? statusColor[status] ?? "var(--muted-foreground)" : data.problem ? "var(--wf-warn)" : "color-mix(in srgb, var(--muted-foreground) 45%, transparent)"
  const accent = categoryColor(entry.category)
  const flow = `${inputs.length ? inputs.map((socket) => socket.accepts === "any" ? "Any" : DATA_TYPE_LABEL[socket.accepts[0]]).join(" + ") : "Files"} → ${entry.output ? DATA_TYPE_LABEL[entry.output] : "Download"}`

  return (
    <div
      data-node-kind={node.kind}
      data-node-status={status ?? "idle"}
      data-problem={message ? "true" : undefined}
      className={`relative w-[236px] rounded-2xl border bg-card text-left shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_rgb(0_0_0/0.06)] transition-[border-color,box-shadow] ${
        selected ? "border-foreground/60 ring-2 ring-foreground/10" : failure ? "border-[var(--wf-fail)]" : data.problem ? "border-[var(--wf-warn)]/70" : "border-border"
      } ${data.warning && !selected ? "opacity-70" : ""}`}
    >
      {inputs.map((socket, index) => (
        <Handle
          key={socket.id}
          id={socket.id}
          type="target"
          position={Position.Left}
          title={`${socket.label}: ${socket.accepts === "any" ? "any files" : socket.accepts.map((type) => DATA_TYPE_LABEL[type]).join(" or ")}${socket.many ? " (several)" : ""}`}
          className={handleClass}
          style={{ background: typeColor(socketType(socket)), top: inputs.length > 1 ? 54 + index * 22 : 22 }}
        />
      ))}

      <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-2" data-node-header="">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg" style={{ color: accent, background: `color-mix(in srgb, ${accent} 14%, transparent)` }}>
          <RegistryIcon name={entry.icon} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold leading-4 text-foreground">{entry.name}</span>
          <span className="block truncate text-[10px] leading-4 text-muted-foreground">{flow}</span>
        </span>
        <span
          className={`size-2 shrink-0 rounded-full ${status === "running" ? "animate-pulse" : ""}`}
          style={{ background: dot }}
          role="img"
          aria-label={status ? STATUS_LABEL[status] : data.problem ? "Needs attention" : "Ready"}
        />
      </div>

      {inputs.length > 1 && (
        <div className="space-y-[6px] px-3 pb-1 text-[10px] text-muted-foreground">
          {inputs.map((socket) => <p key={socket.id} className="h-4 leading-4">{socket.label}</p>)}
        </div>
      )}

      {(isInput || fields.length > 0) && (
        <div className="space-y-1.5 border-t border-border/70 px-3 py-2">
          {isInput && (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{fileSummary(node.kind, data.files)}</span>
              <button
                type="button"
                disabled={data.disabled}
                onClick={(event) => { event.stopPropagation(); data.onPickFiles(node.id) }}
                className="nodrag flex h-7 shrink-0 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40"
              >
                <FilePlus2 className="size-3" aria-hidden="true" /> Choose
              </button>
            </div>
          )}
          {fields.map((field) => (
            <FieldControl key={field.key} field={field} options={node.options} size="compact" idPrefix={`card-${node.id}`} disabled={data.disabled} onChange={(key, value) => data.onOption(node.id, key, value)} />
          ))}
        </div>
      )}

      {(status === "completed" && data.detail) && <p className="border-t border-border/70 px-3 py-1.5 text-[10.5px] text-[var(--wf-ok)]">{data.detail}</p>}
      {status === "skipped" && <p className="border-t border-border/70 px-3 py-1.5 text-[10.5px] text-muted-foreground">Skipped: an earlier step failed.</p>}
      {message && (
        <p className={`flex gap-1.5 border-t border-border/70 px-3 py-1.5 text-[10.5px] leading-[14px] ${failure ? "text-[var(--wf-fail)]" : "text-[var(--wf-warn)]"}`} role={failure ? "alert" : undefined}>
          <CircleAlert className="mt-px size-3 shrink-0" aria-hidden="true" />
          <span className="line-clamp-3 min-w-0">{message}</span>
        </p>
      )}
      {status === "running" && (
        <div className="absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <div className="h-full bg-[var(--wf-run)] transition-[width] duration-200" style={{ width: `${Math.round((data.progress ?? 0) * 100)}%` }} />
        </div>
      )}

      {entry.output && (
        <Handle id="out" type="source" position={Position.Right} title={`Gives ${DATA_TYPE_LABEL[entry.output]}`} className={handleClass} style={{ background: typeColor(entry.output), top: 22 }} />
      )}
    </div>
  )
})

export const nodeTypes = { step: NodeCard }

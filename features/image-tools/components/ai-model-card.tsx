"use client"

import * as React from "react"
import { CircleAlert, Cpu, Download, LoaderCircle, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { cn } from "@/lib/utils"

import type { AiModelHandle } from "../hooks/use-ai-model"
import { BACKEND_LABEL, megabytes } from "../model/ai-models"
import { ProgressBar } from "./image-tool-ui"

/**
 * The model's place in the settings panel: the one-time download prompt with its size, the download's progress
 * and cancel, then what the model is and what it runs on.
 */
export function AiModelCard({ model }: { model: AiModelHandle }) {
  const { plan, state, backend, persistent } = model
  const runsOn = backend ?? plan?.backend
  return (
    <section className="rounded-2xl border border-border bg-background/30 p-3.5" aria-label="AI model" data-model-status={state.status}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Cpu className="size-3.5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px]/[16px] font-medium text-foreground">{plan?.model.name ?? "AI model"}</p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {plan ? <>{plan.model.license} · <a href={plan.model.source} target="_blank" rel="noreferrer" className="underline decoration-border underline-offset-2 hover:text-foreground">source</a></> : "Checking this device…"}
          </p>
        </div>
      </div>

      {state.status === "checking" && <p className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Looking for the model on this device…</p>}

      {(state.status === "missing" || state.status === "error") && (
        <div className="mt-3 space-y-2.5">
          {state.status === "error"
            ? <p className="flex items-start gap-1.5 rounded-xl border border-destructive/20 bg-destructive/10 px-2.5 py-2 text-[11px] leading-4 text-destructive" role="alert"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {state.message}</p>
            : state.notice && <p className="text-[11px] leading-4 text-muted-foreground" role="status">{state.notice}</p>}
          <p className="text-[11px] leading-5 text-muted-foreground" data-testid="model-prompt">
            Downloads <span className="font-medium text-foreground">{megabytes(state.bytes)}</span> once: {state.engine ? "the model and the engine that runs it" : "the model"}{persistent ? ", kept in this browser so it works offline after that" : ""}. Your images never leave this device.
          </p>
          <ActionButton tone="primary" size="md" className="w-full" onClick={() => void model.download()} disabled={!plan}>
            <Download className="size-3.5" aria-hidden="true" /> {state.status === "error" ? "Try again" : `Download ${megabytes(state.bytes)}`}
          </ActionButton>
        </div>
      )}

      {state.status === "downloading" && (
        <div className="mt-3 space-y-2" aria-live="polite">
          <p className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Downloading model…</span>
            <span className="tabular-nums" data-testid="model-progress">{megabytes(state.loaded)} of {megabytes(state.total)}</span>
          </p>
          <ProgressBar value={state.total ? state.loaded / state.total : 0} label="Model download" />
          <ActionButton tone="secondary" size="md" className="w-full" onClick={model.cancelDownload}><Square className="size-3" aria-hidden="true" /> Cancel download</ActionButton>
        </div>
      )}

      {state.status === "ready" && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[11px] leading-4 text-foreground">Ready on this device.</p>
          <p className="text-[11px] leading-4 text-muted-foreground" data-testid="model-backend">
            {backend ? "Running on " : "Will run on "}<span className={cn("font-medium", backend && "text-foreground")}>{runsOn ? BACKEND_LABEL[runsOn] : "…"}</span>
            {runsOn === "wasm" && ". Slower than a GPU, but it works everywhere."}
          </p>
          {!persistent && <p className="text-[11px] leading-4 text-muted-foreground">This browser can’t keep it, so it downloads again next visit.</p>}
          <button type="button" onClick={() => void model.remove()} className="text-[11px] text-muted-foreground underline decoration-border underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Remove model from this device
          </button>
        </div>
      )}
    </section>
  )
}

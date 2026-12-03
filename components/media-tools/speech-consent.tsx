"use client"

import * as React from "react"
import { CloudDownload } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { formatMegabytes, languageName } from "@/lib/speech/model/whisper"

import type { ConsentRequest, RunState } from "./use-transcription"

/**
 * The parts of running Whisper every tool shares: the question asked before any model byte is downloaded, and
 * what a run is doing in words. The speech tools and the Podcast Editor use the same ones.
 */

export function describeRun(run: RunState): { label: string; value: number } {
  if (run.stage === "decoding") return { label: "Reading the audio", value: 0.02 }
  if (run.stage === "loading") return { label: run.fetching ? "Downloading the model" : "Loading the model", value: run.download }
  if (run.stage === "detecting") return { label: "Detecting the language", value: 0 }
  const { done, total } = run.windows
  const language = run.language ? ` · ${languageName(run.language)}` : ""
  return { label: total ? `Transcribing · ${Math.min(done + 1, total)} of ${total} × 30 s${language}` : `Transcribing${language}`, value: total ? done / total : 0 }
}

/** Asks before downloading a model: what, how big, from where, and that the recording stays here. */
export function ConsentDialog({ request }: { request: ConsentRequest | null }) {
  const titleId = React.useId()
  const accept = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => { if (request) accept.current?.focus() }, [request])
  if (!request) return null
  const { model, device, bytes, answer, title, purpose } = request
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby={titleId}
      onKeyDown={(event) => { if (event.key === "Escape") answer(false) }}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><CloudDownload className="size-5" aria-hidden="true" /></span>
        <h2 id={titleId} className="mt-4 text-base font-semibold">{title ?? "Download the speech model?"}</h2>
        <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
          {purpose ?? "To turn speech into text on this device"}, {model.name} needs to be downloaded once. Your recording stays on this device and is never uploaded.
        </p>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl border border-border bg-background/40 p-3 text-[12px]/[16px]">
          <dt className="text-muted-foreground">Size</dt><dd className="font-medium tabular-nums" data-testid="consent-size">{formatMegabytes(bytes)}</dd>
          <dt className="text-muted-foreground">From</dt><dd className="min-w-0 break-words">Hugging Face (huggingface.co/{model.repo})</dd>
          <dt className="text-muted-foreground">Runs on</dt><dd>{device === "webgpu" ? "Graphics card (WebGPU)" : "Processor (WebAssembly)"}</dd>
          <dt className="text-muted-foreground">Licence</dt><dd className="min-w-0 break-words">{model.license}</dd>
        </dl>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">It’s kept in this browser, so next time it’s ready without downloading. You can remove it from the tool’s settings.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <ActionButton tone="secondary" size="md" onClick={() => answer(false)}>Not now</ActionButton>
          <ActionButton ref={accept} size="md" onClick={() => answer(true)}>Download {formatMegabytes(bytes)}</ActionButton>
        </div>
      </div>
    </div>
  )
}

"use client"

import * as React from "react"
import * as Dialog from "@radix-ui/react-dialog"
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

/**
 * Asks before downloading a model: what, how big, from where, and that the recording stays here. A Radix dialog,
 * so focus stays inside while it's open; it goes back to the button that asked once it closes.
 */
export function ConsentDialog({ request }: { request: ConsentRequest | null }) {
  const accept = React.useRef<HTMLButtonElement>(null)
  const opener = React.useRef<HTMLElement | null>(null)
  const returnTo = React.useRef<ConsentRequest["returnTo"]>(undefined)
  // Noted as soon as the question is asked, before the button that asked is disabled and could lose focus.
  React.useLayoutEffect(() => {
    if (!request) return
    returnTo.current = request.returnTo
    if (!opener.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) opener.current = document.activeElement
  }, [request])
  return (
    <Dialog.Root open={request !== null} onOpenChange={(open) => { if (!open) request?.answer(false) }}>
      {request && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[3px]" />
          <Dialog.Content
            className="fixed top-1/2 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-5 shadow-xl outline-none"
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              accept.current?.focus()
            }}
            onCloseAutoFocus={(event) => {
              // With no Radix trigger, Radix would drop focus on the page.
              event.preventDefault()
              // The run button the page named, else whatever had focus when the question was asked.
              const target = returnTo.current?.current ?? (opener.current?.isConnected ? opener.current : null)
              target?.focus()
              opener.current = null
              returnTo.current = undefined
            }}
            // A stray click beside it isn't an answer; Escape and "Not now" are.
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            <ConsentBody request={request} accept={accept} />
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}

function ConsentBody({ request, accept }: { request: ConsentRequest; accept: React.RefObject<HTMLButtonElement | null> }) {
  const { model, device, bytes, answer, title, purpose } = request
  return (
    <>
      <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><CloudDownload className="size-5" aria-hidden="true" /></span>
      <Dialog.Title className="mt-4 text-base font-semibold">{title ?? "Download the speech model?"}</Dialog.Title>
      <Dialog.Description className="mt-2 text-[13px] leading-6 text-muted-foreground">
        {purpose ?? "To turn speech into text on this device"}, {model.name} needs to be downloaded once. Your recording stays on this device and is never uploaded.
      </Dialog.Description>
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
    </>
  )
}

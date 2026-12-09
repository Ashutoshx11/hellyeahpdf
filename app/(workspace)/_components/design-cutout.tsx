"use client"

import * as React from "react"
import { Eraser, LoaderCircle } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { Dialog } from "@/features/design-editor/components/ui"
import { AiModelCard } from "@/features/image-tools/components/ai-model-card"
import { useAiModel } from "@/features/image-tools/hooks/use-ai-model"

/**
 * Removes a screenshot's background inside the Screenshot Editor with the Image Studio's on-device model. The model is only
 * downloaded after the prompt in the card is accepted; the picture never leaves this device.
 */
export function DesignCutout({ file, name, onDone, onClose }: { file: Blob; name: string; onDone: (cutout: Blob) => void; onClose: () => void }) {
  const model = useAiModel("remove-background")
  const [progress, setProgress] = React.useState<number | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const working = progress !== null

  async function run() {
    setError(null)
    setProgress(0)
    try {
      const result = await model.getEngine().run(file, { kind: "remove-background", background: null, feather: 1, format: "png", quality: 0.92 }, setProgress)
      onDone(result.blob)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setProgress(null)
    }
  }

  return (
    <Dialog title="Remove background" icon={<Eraser />} closeLabel="Close background removal" onClose={onClose} busy={working} testId="cutout-dialog"
      footer={<p className="text-[11px] leading-4 text-muted-foreground">Runs on this device. Your image isn’t uploaded.</p>}>
      <p className="text-[12px] leading-5 text-muted-foreground">Cuts the subject out of <span className="font-medium text-foreground">{name}</span> onto transparency. Best on photos and product shots; screenshots of apps usually look better framed.</p>
      <AiModelCard model={model} />
      {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[12px] leading-4 text-destructive" role="alert">{error}</p>}
      <ActionButton className="w-full" disabled={model.state.status !== "ready" || working} onClick={() => void run()}>
        {working ? <><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Cutting out {Math.round((progress ?? 0) * 100)}%</> : "Remove background"}
      </ActionButton>
    </Dialog>
  )
}

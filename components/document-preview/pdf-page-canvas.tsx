"use client"

import { useEffect, useRef, useState } from "react"
import { PiFilePdf, PiSpinnerGap } from "react-icons/pi"

import type { PreviewDocument } from "@/lib/document-runtime/preview/contracts"
import { previewErrorMessage } from "@/lib/document-runtime/preview/pdf-preview"

export function PdfPageCanvas({ document, pageNumber, width, zoom = "fit", thumbnail = false }: {
  document: PreviewDocument; pageNumber: number; width: number; zoom?: number | "fit"; thumbnail?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")
  const [error, setError] = useState("")

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0) return
    const controller = new AbortController()
    document.renderPage({
      canvas, pageNumber, width, zoom, maximumHeight: thumbnail ? 94 : undefined,
      pixelRatio: thumbnail ? 1 : window.devicePixelRatio, signal: controller.signal, thumbnail,
    }).then(() => {
      if (!controller.signal.aborted) setStatus("ready")
    }).catch((reason) => {
      if (!controller.signal.aborted) { setStatus("error"); setError(previewErrorMessage(reason)) }
    }).finally(() => {
      if (controller.signal.aborted) { canvas.width = 0; canvas.height = 0 }
    })
    return () => { controller.abort(); canvas.width = 0; canvas.height = 0 }
  }, [document, pageNumber, width, zoom, thumbnail])

  return (
    <div className={thumbnail ? "relative flex h-[94px] w-[72px] items-center justify-center" : "relative min-h-40"} data-render-state={status}>
      {status === "loading" && <span className="absolute inset-0 flex items-center justify-center gap-2 text-[12px]/[16px] text-muted-foreground" role={thumbnail ? undefined : "status"}>
        <PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{!thumbnail && `Rendering page ${pageNumber}…`}
      </span>}
      <canvas ref={canvasRef} role="img" aria-label={`PDF page ${pageNumber}`} aria-hidden={status !== "ready"} data-pdf-page={pageNumber}
        className={`mx-auto block bg-white shadow-sm ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
      {status === "error" && <div role={thumbnail ? undefined : "alert"} className={thumbnail ? "text-muted-foreground" : "max-w-sm p-5 text-center text-[12px] leading-5 text-foreground"}>
        <PiFilePdf className="mx-auto size-5" aria-hidden="true" />{!thumbnail && <p className="mt-2">{error} Use Retry preview above to reopen the document.</p>}
      </div>}
    </div>
  )
}

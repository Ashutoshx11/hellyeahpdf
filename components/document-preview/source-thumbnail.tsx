"use client"

import { useEffect, useRef, useState } from "react"
import { PiFilePdf, PiSpinnerGap } from "react-icons/pi"

import { renderSourceThumbnail } from "@/lib/document-runtime/preview/pdf-preview"

/** At most 30 tiny source canvases; parsing documents is serialized and then disposed. */
export function SourceThumbnail({ blob, label, enabled }: { blob: Blob; label: string; enabled: boolean }) {
  const hostRef = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [status, setStatus] = useState<"pending" | "ready" | "error">("pending")

  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "60px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !visible || !enabled || status !== "pending") return
    const controller = new AbortController()
    renderSourceThumbnail(blob, canvas, controller.signal).then(() => {
      if (!controller.signal.aborted) setStatus("ready")
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("error")
    })
    return () => controller.abort()
  }, [blob, visible, enabled, status])

  return <span ref={hostRef} className="relative flex h-[84px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted/40 text-muted-foreground">
    <canvas ref={canvasRef} role="img" aria-label={label} aria-hidden={status !== "ready"} className={`block bg-white ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
    {status !== "ready" && <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">{visible && enabled && status === "pending" ? <PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" /> : <PiFilePdf className="size-5" />}</span>}
  </span>
}

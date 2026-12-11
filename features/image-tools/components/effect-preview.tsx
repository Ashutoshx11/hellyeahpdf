"use client"

import * as React from "react"

import { paintJob } from "../lib/paint"
import type { ImageJob } from "../model/jobs"
import { planJob } from "../model/jobs"

/** The preview is drawn at most this many pixels on its longest side; the result is made at full size. */
const PREVIEW_SIDE = 960

/**
 * One image with the tool's settings applied, redrawn as they change. It uses the same drawing code as the
 * worker at a smaller size, so what it shows is what the download will look like.
 */
export function EffectPreview({ file, job, label }: { file: File; job: ImageJob; label: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  // Each decoded bitmap remembers what it was made from, so a stale one is never drawn while the next decodes.
  const [decoded, setDecoded] = React.useState<{ from: Blob; bitmap: ImageBitmap | null } | null>(null)
  const [decodedLogo, setDecodedLogo] = React.useState<{ from: Blob; bitmap: ImageBitmap | null } | null>(null)
  const logoBlob = job.kind === "watermark" && job.mark.kind === "logo" ? job.mark.logo : undefined
  const picture = decoded?.from === file ? decoded.bitmap : null
  const broken = decoded?.from === file && !decoded.bitmap
  const logo = logoBlob && decodedLogo?.from === logoBlob ? decodedLogo.bitmap : null

  React.useEffect(() => {
    let live = true
    let made: ImageBitmap | null = null
    void (async () => {
      try {
        // Upright first (phone photos carry their rotation), then scaled down for a quick preview.
        const full = await createImageBitmap(file, { imageOrientation: "from-image" })
        const scale = Math.min(1, PREVIEW_SIDE / Math.max(full.width, full.height))
        made = scale < 1
          ? await createImageBitmap(full, { resizeWidth: Math.max(1, Math.round(full.width * scale)), resizeHeight: Math.max(1, Math.round(full.height * scale)), resizeQuality: "high" })
          : full
        if (made !== full) full.close()
        if (live) setDecoded({ from: file, bitmap: made })
        else made.close()
      } catch {
        if (live) setDecoded({ from: file, bitmap: null })
      }
    })()
    return () => {
      live = false
      made?.close()
    }
  }, [file])

  React.useEffect(() => {
    if (!logoBlob) return
    let live = true
    let made: ImageBitmap | null = null
    void createImageBitmap(logoBlob).then((bitmap) => {
      made = bitmap
      if (live) setDecodedLogo({ from: logoBlob, bitmap })
      else bitmap.close()
    }, () => { if (live) setDecodedLogo({ from: logoBlob, bitmap: null }) })
    return () => {
      live = false
      made?.close()
    }
  }, [logoBlob])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !picture) return
    const plan = planJob(job, { width: picture.width, height: picture.height })
    canvas.width = plan.width
    canvas.height = plan.height
    const context = canvas.getContext("2d", { willReadFrequently: job.kind === "adjust" })
    if (!context) return
    context.clearRect(0, 0, plan.width, plan.height)
    paintJob(context, picture, job, plan, { logo })
  }, [picture, logo, job])

  return (
    <figure className="mb-4 overflow-hidden rounded-2xl border border-border bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px]">
      {broken
        ? <p className="p-6 text-center text-[12px] text-muted-foreground">This image can’t be previewed in this browser.</p>
        : <canvas ref={canvasRef} data-testid="effect-preview" role="img" aria-label={label} className="mx-auto block max-h-[380px] max-w-full object-contain" />}
      <figcaption className="border-t border-border bg-card/80 px-3 py-2 text-[11px] text-muted-foreground">Preview of {file.name}. Every image in the list gets the same settings.</figcaption>
    </figure>
  )
}

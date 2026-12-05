"use client"

import * as React from "react"

import { useBlobImage } from "./image-tool-ui"

const CHECKER = "bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px]"

/**
 * Before and after, one over the other: the slider (a native range input, so arrow keys work) reveals the result
 * from the left. A checkerboard shows through transparent areas.
 */
export function CompareView({ before, after, width, height, label }: { before: Blob; after: Blob; width: number; height: number; label: string }) {
  const [split, setSplit] = React.useState(50)
  const beforeRef = useBlobImage(before)
  const afterRef = useBlobImage(after)
  return (
    <figure className="mb-4" data-testid="compare-view">
      <div className="mx-auto overflow-hidden rounded-2xl border border-border" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `min(100%, ${Math.round(520 * width / height)}px)` }}>
        <div className={`relative size-full ${CHECKER}`}>
          {/* Each side is clipped to its half, so transparent parts of the result show the checkerboard, not the original. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- local blobs */}
          <img ref={beforeRef} alt="Before" className="absolute inset-0 size-full object-contain" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
          {/* eslint-disable-next-line @next/next/no-img-element -- local blobs */}
          <img ref={afterRef} alt="After" className="absolute inset-0 size-full object-contain" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-foreground/70 shadow-[0_0_0_1px_var(--background)]" style={{ left: `${split}%` }} />
          <span aria-hidden="true" className="pointer-events-none absolute top-2 left-2 rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-foreground backdrop-blur-sm">After</span>
          <span aria-hidden="true" className="pointer-events-none absolute top-2 right-2 rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-foreground backdrop-blur-sm">Before</span>
        </div>
      </div>
      <figcaption className="mt-3 flex items-center gap-3">
        <label htmlFor="compare-split" className="shrink-0 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</label>
        <input id="compare-split" type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} aria-valuetext={`${split}% after`} style={{ "--fill": `${split}%` } as React.CSSProperties} className="studio-range h-11 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent outline-none @4xl:h-6" />
      </figcaption>
    </figure>
  )
}

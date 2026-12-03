"use client"

/**
 * Small pictures for the panels' preset tiles (frames, shadows, the 3D camera, the webcam's shape), drawn with CSS so
 * they follow the theme. Each shows the result: a recording on a backdrop, the way Screenshot Studio's style tiles do.
 */

import * as React from "react"
import { RotateCw } from "lucide-react"

import { cn } from "@/lib/utils"

import type { Camera3DPreset, LookFrame } from "../model/look"
import type { Shadow } from "../model/project"

/** The backdrop every tile draws on: a soft wash, so a white "recording" reads in both themes. */
function Backdrop({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("absolute inset-0 flex items-center justify-center bg-gradient-to-br from-foreground/[0.10] to-foreground/[0.03]", className)}>{children}</span>
}

/** A stand-in recording: a light page with a few lines on it. */
function Page({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span className={cn("flex flex-col gap-[3px] p-[5px]", dark ? "bg-neutral-800" : "bg-white", className)}>
      <span className={cn("h-[3px] w-3/5 rounded-full", dark ? "bg-white/30" : "bg-neutral-300")} />
      <span className={cn("h-[3px] w-4/5 rounded-full", dark ? "bg-white/20" : "bg-neutral-200")} />
      <span className={cn("h-[3px] w-2/5 rounded-full", dark ? "bg-white/20" : "bg-neutral-200")} />
    </span>
  )
}

export function FrameTile({ frame }: { frame: LookFrame }) {
  if (frame === "browser-light" || frame === "browser-dark") {
    const dark = frame === "browser-dark"
    return (
      <Backdrop>
        <span className={cn("flex w-[70%] flex-col overflow-hidden rounded-[4px] shadow-md ring-1", dark ? "bg-neutral-900 ring-white/10" : "bg-neutral-100 ring-black/10")}>
          <span className="flex h-[9px] items-center gap-[2px] px-[4px]">
            <span className="size-[3px] rounded-full bg-[#ff5f57]" /><span className="size-[3px] rounded-full bg-[#febc2e]" /><span className="size-[3px] rounded-full bg-[#28c840]" />
          </span>
          <Page dark={dark} className="h-[30px]" />
        </span>
      </Backdrop>
    )
  }
  if (frame === "laptop") {
    return (
      <Backdrop className="flex-col">
        <span className="rounded-t-[4px] bg-neutral-900 p-[3px] pb-[4px] shadow-md"><Page className="h-[30px] w-[44px]" /></span>
        <span className="h-[4px] w-[64px] rounded-b-[3px] bg-neutral-500 dark:bg-neutral-400" />
      </Backdrop>
    )
  }
  if (frame === "monitor") {
    return (
      <Backdrop className="flex-col">
        <span className="rounded-[3px] bg-neutral-900 p-[3px] shadow-md"><Page className="h-[30px] w-[52px]" /></span>
        <span className="h-[6px] w-[4px] bg-neutral-500 dark:bg-neutral-400" />
        <span className="h-[2px] w-[22px] rounded-full bg-neutral-500 dark:bg-neutral-400" />
      </Backdrop>
    )
  }
  return <Backdrop><Page className="h-[38px] w-[70%] rounded-[5px] shadow-md" /></Backdrop>
}

const SHADOWS: Record<Shadow, string> = {
  none: "shadow-none ring-1 ring-black/10",
  light: "shadow-[0_2px_6px_rgb(0_0_0/0.18)]",
  medium: "shadow-[0_5px_12px_rgb(0_0_0/0.3)]",
  strong: "shadow-[0_9px_20px_rgb(0_0_0/0.5)]",
}

export function ShadowTile({ shadow }: { shadow: Shadow }) {
  return <Backdrop><span className={cn("block h-[44%] w-[56%] rounded-[5px] bg-white", SHADOWS[shadow])} /></Backdrop>
}

export function Camera3DTile({ preset }: { preset: Camera3DPreset }) {
  const turn = preset === "left" ? "rotateY(28deg)" : preset === "right" ? "rotateY(-28deg)" : preset === "orbit" ? "rotateX(14deg) rotateY(-18deg)" : "none"
  return (
    <Backdrop>
      <span className="flex size-full items-center justify-center [perspective:120px]">
        <span className="block w-[64%] [transform-style:preserve-3d]" style={{ transform: turn }}>
          <Page className="h-[36px] w-full rounded-[4px] shadow-[0_6px_14px_rgb(0_0_0/0.35)]" />
        </span>
      </span>
      {preset === "orbit" && <RotateCw className="absolute top-1.5 right-1.5 size-3 text-foreground/60" aria-hidden="true" />}
    </Backdrop>
  )
}

export function CameraShapeTile({ shape }: { shape: "circle" | "rounded" }) {
  return (
    <Backdrop>
      <Page className="relative h-[60%] w-[74%] rounded-[4px] shadow-md" />
      <span className={cn("absolute right-[16%] bottom-[16%] size-[34%] max-h-6 max-w-6 border-2 border-white bg-gradient-to-br from-sky-400 to-indigo-500 shadow-md", shape === "circle" ? "rounded-full" : "rounded-[6px]")} />
    </Backdrop>
  )
}

/** A colour or gradient fill for a background tile. */
export function FillTile({ background }: { background: string }) {
  return <span className="absolute inset-0" style={{ background }} />
}

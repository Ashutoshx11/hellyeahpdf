"use client"

import type * as React from "react"
import Link from "next/link"
import type { IconType } from "react-icons"
import { PiArrowUpRight } from "react-icons/pi"

import { registryIcons } from "@/components/registry/registry-icon"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { ToolCardGraphic } from "@/components/graphics/tool-cards/tool-card-graphics"
import type { IconName, StudioId } from "@/lib/registry"
import { cn } from "@/lib/utils"

type ToolCardProps = {
  name: string
  description?: string
  /** A react-icons component, or a registry icon name (usable from server components). */
  icon: IconType | IconName
  /** Where the card goes. Without one the card is shown but can't be opened. */
  href?: string
  /** Not built yet: tagged "Planned" and, unless it has an href, not clickable. */
  planned?: boolean
  /** Extra controls laid over the card's bottom-right corner, such as Remove on the Starred page. */
  action?: React.ReactNode
  /** Picks the art for cards whose name isn't a registry tool, such as workflow templates. */
  studio?: StudioId
}

export function PlannedTag() {
  return <span className="shrink-0 rounded-full border border-black/10 bg-white/90 px-2 py-0.5 text-[10px] font-medium text-neutral-500 dark:border-white/10 dark:bg-neutral-900/90 dark:text-neutral-400">Planned</span>
}

/**
 * The one card every tool list uses (Home, studios, category pages, Starred): icon, name and description,
 * with the tool's illustration faded into the top-right corner.
 */
export function ToolCard({ name, description, icon, href, planned = false, action, studio }: ToolCardProps) {
  const Icon = typeof icon === "string" ? registryIcons[icon] : icon
  const clickable = Boolean(href)
  return (
    <div className="relative h-full">
      <SoftPillButton
        {...(clickable ? { as: Link, href } : { as: "div", "aria-disabled": true, role: undefined })}
        variant="secondary"
        roundedClassName="rounded-2xl"
        contentClassName="flex h-full flex-col justify-between"
        className={cn(
          "relative h-full min-h-[148px] overflow-hidden rounded-2xl p-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
          clickable ? "hover:-translate-y-0.5" : "cursor-default opacity-70 active:scale-100",
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 -right-3 z-0 h-[120px] w-[145px] opacity-40 saturate-75 transition-all duration-300 ease-out select-none group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:scale-[1.04] group-hover:opacity-62 sm:-top-2 sm:-right-2 sm:h-[135px] sm:w-[165px] dark:opacity-18 dark:group-hover:opacity-35 [mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)] [-webkit-mask-image:radial-gradient(circle_at_85%_20%,black_45%,transparent_80%)]"
        >
          <ToolCardGraphic toolName={name} icon={Icon} studio={studio} className="h-full w-full text-neutral-950 dark:text-white" />
        </div>

        <div className="relative z-10 flex w-full items-start justify-between">
          <span className="flex size-10 items-center justify-center rounded-xl border border-black/10 bg-black/[0.04] text-neutral-900 transition-colors group-hover:border-black/20 group-hover:bg-black/[0.08] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300 dark:group-hover:border-white/[0.14] dark:group-hover:bg-white/[0.08]">
            <Icon className="size-[18px]" aria-hidden="true" />
          </span>
          {planned ? <PlannedTag /> : (
            <PiArrowUpRight className="size-4 text-neutral-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200" aria-hidden="true" />
          )}
        </div>

        <div className={cn("relative z-10 mt-auto pt-5", action && "pr-16")}>
          <span className="block text-[15px] font-medium tracking-tight text-neutral-800 group-hover:text-neutral-950 dark:text-neutral-200 dark:group-hover:text-white">
            {name}
            {!clickable && <span className="sr-only"> (planned)</span>}
          </span>
          {description && <p className="mt-1 line-clamp-3 text-[12px] leading-relaxed text-muted-foreground" title={description}>{description}</p>}
        </div>
      </SoftPillButton>
      {action && <div className="absolute right-4 bottom-4 z-20">{action}</div>}
    </div>
  )
}


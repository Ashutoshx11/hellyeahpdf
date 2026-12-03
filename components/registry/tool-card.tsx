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
  /** A bigger card with room beside the text for the picture, for studios with only one or two tools. */
  featured?: boolean
}

export function PlannedTag() {
  return <span className="shrink-0 rounded-full border border-black/10 bg-white/90 px-2 py-0.5 text-[10px] font-medium text-neutral-500 dark:border-white/10 dark:bg-neutral-900/90 dark:text-neutral-400">Planned</span>
}

/**
 * The one card every tool list uses (Home, studios, category pages, Starred): icon, name and description, with the
 * tool's illustration as a small picture in the top-right corner. The picture stays above the title, and titles start
 * at the same height in every card, so a row of cards lines up whatever the description length.
 */
export function ToolCard({ name, description, icon, href, planned = false, action, studio, featured = false }: ToolCardProps) {
  const Icon = typeof icon === "string" ? registryIcons[icon] : icon
  const clickable = Boolean(href)
  return (
    <div className="relative h-full">
      <SoftPillButton
        {...(clickable ? { as: Link, href } : { as: "div", "aria-disabled": true, role: undefined })}
        variant="secondary"
        roundedClassName="rounded-2xl"
        contentClassName="flex h-full flex-col"
        className={cn(
          "relative h-full overflow-hidden rounded-2xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
          featured ? "min-h-[208px] p-6" : "min-h-[148px] p-5",
          clickable ? "hover:-translate-y-0.5" : "cursor-default opacity-70 active:scale-100",
        )}
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute z-0 flex select-none",
            // Beside the arrow (or the wider Planned tag), never over the title.
            featured ? "top-3 right-11 h-[52px] w-[68px] sm:inset-y-0 sm:right-12 sm:h-auto sm:w-[140px] sm:items-center" : cn("top-3 h-[52px] w-[68px]", planned ? "right-[88px]" : "right-11"),
          )}
        >
          <div className={cn("w-full opacity-55 saturate-75 transition-[opacity,transform] duration-300 ease-out group-hover:-translate-y-0.5 group-hover:opacity-80 dark:opacity-35 dark:group-hover:opacity-55", featured ? "h-full sm:h-[112px]" : "h-full")}>
            <ToolCardGraphic toolName={name} icon={Icon} studio={studio} className="h-full w-full text-neutral-950 dark:text-white" />
          </div>
        </div>

        <span className={cn("relative z-10 flex items-center justify-center rounded-xl border border-black/10 bg-black/[0.04] text-neutral-900 transition-colors group-hover:border-black/20 group-hover:bg-black/[0.08] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300 dark:group-hover:border-white/[0.14] dark:group-hover:bg-white/[0.08]", featured ? "size-11" : "size-10")}>
          <Icon className={featured ? "size-5" : "size-[18px]"} aria-hidden="true" />
        </span>

        <span className={cn("absolute top-0 right-0 z-10 flex items-center", featured ? "h-11" : "h-10")}>
          {planned ? <PlannedTag /> : (
            <PiArrowUpRight className="size-4 text-neutral-400 transition-[transform,color] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-neutral-950 dark:text-neutral-500 dark:group-hover:text-neutral-200" aria-hidden="true" />
          )}
        </span>

        <div className={cn("relative z-10 mt-5", action && "pr-16", featured && "sm:mt-auto sm:pr-[176px]")}>
          <span className={cn("block font-medium tracking-tight text-neutral-800 group-hover:text-neutral-950 dark:text-neutral-200 dark:group-hover:text-white", featured ? "text-[17px] leading-6" : "text-[15px] leading-5")}>
            {name}
            {!clickable && <span className="sr-only"> (planned)</span>}
          </span>
          {description && <p className={cn("mt-1.5 text-muted-foreground", featured ? "line-clamp-4 max-w-[46ch] text-[13px] leading-5" : "line-clamp-3 text-[12px] leading-[18px]")} title={description}>{description}</p>}
        </div>
      </SoftPillButton>
      {action && <div className="absolute right-4 bottom-4 z-20">{action}</div>}
    </div>
  )
}

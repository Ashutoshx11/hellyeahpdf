"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { PiClockCounterClockwise, PiGithubLogo, PiHouse, PiMagnifyingGlass, PiSidebarSimple, PiStar } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { WorkspaceSettings } from "@/components/workspace/workspace-settings"
import { BRAND, studioForPath, studios, studioTools } from "@/lib/registry"
import { cn } from "@/lib/utils"

const itemClass =
  "relative flex size-10 shrink-0 items-center justify-center rounded-xl [@media(max-height:820px)]:size-8 [@media(max-height:820px)]:rounded-lg text-muted-foreground outline-none transition-[background-color,color,transform] duration-150 hover:bg-sidebar-accent/70 hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-foreground motion-reduce:transform-none"

function RailTip({ label, hint, children }: { label: string; hint?: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="flex items-center gap-2">
        <span>{label}</span>
        {hint && <span className="text-[10px] opacity-60">{hint}</span>}
      </TooltipContent>
    </Tooltip>
  )
}

/** The page you're on, as the rail sees it: a studio, or Home for everything else. */
export function useActiveStudio() {
  const pathname = usePathname()
  return studioForPath(pathname) ?? "home"
}

type StudioRailProps = {
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onOpenPalette: () => void
  onNavigate?: () => void
}

/**
 * The first level of navigation: Home and every studio, then search and your own lists. Studios with
 * nothing working yet are still here, marked as planned, and open their roadmap page.
 */
export function StudioRail({ sidebarOpen, onToggleSidebar, onOpenPalette, onNavigate }: StudioRailProps) {
  const pathname = usePathname()
  const active = useActiveStudio()

  return (
    <TooltipProvider delayDuration={250}>
      {/* Short windows (a laptop at 125–150% zoom) get smaller buttons, and the extras also on Home step aside, so every studio stays in view. */}
      <nav aria-label="Studios" className="flex h-full w-14 shrink-0 flex-col items-center gap-1 py-2.5 [@media(max-height:820px)]:gap-0.5 [@media(max-height:820px)]:py-2">
        <Link href="/dashboard" onClick={onNavigate} aria-label={`${BRAND.name} home`} className="mb-1 flex size-10 shrink-0 items-center justify-center rounded-xl outline-none [@media(max-height:820px)]:size-8 hover:opacity-85 focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <Image src="/images/hellyeahpdf-icon-light.svg" alt="" width={22} height={22} className="size-[22px] object-contain dark:hidden" priority />
          <Image src="/images/hellyeahpdf-icon.svg" alt="" width={22} height={22} className="hidden size-[22px] object-contain dark:block" priority />
        </Link>
        <RailTip label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} hint="Ctrl B">
          <button type="button" onClick={onToggleSidebar} aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} aria-pressed={sidebarOpen} className={itemClass}>
            <PiSidebarSimple className="size-[18px]" aria-hidden="true" />
          </button>
        </RailTip>

        <div className="my-1 h-px w-6 bg-border" aria-hidden="true" />

        <ul className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none] [@media(max-height:820px)]:gap-0.5">
          <li>
            <RailTip label="Home">
              <Link href="/dashboard" onClick={onNavigate} data-active={active === "home" && pathname === "/dashboard"} aria-current={pathname === "/dashboard" ? "page" : undefined} aria-label="Home" className={itemClass}>
                <PiHouse className="size-[18px]" aria-hidden="true" />
              </Link>
            </RailTip>
          </li>
          {studios.map((studio) => {
            const planned = studioTools(studio.id).length === 0
            return (
              <li key={studio.id}>
                <RailTip label={studio.name} hint={planned ? "Planned" : undefined}>
                  <Link
                    href={studio.route}
                    onClick={onNavigate}
                    data-active={active === studio.id}
                    aria-current={pathname === studio.route ? "page" : undefined}
                    aria-label={planned ? `${studio.name} (planned)` : studio.name}
                    className={cn(itemClass, planned && "opacity-55 hover:opacity-100")}
                  >
                    <RegistryIcon name={studio.icon} className="size-[18px]" />
                    {active === studio.id && <span className="absolute -left-2 h-5 w-[3px] rounded-r-full bg-foreground" aria-hidden="true" />}
                  </Link>
                </RailTip>
              </li>
            )
          })}
        </ul>

        <div className="my-1 h-px w-6 bg-border" aria-hidden="true" />
        <RailTip label="Search everything" hint="Ctrl K">
          <button type="button" onClick={onOpenPalette} aria-label="Search everything" aria-keyshortcuts="Control+K Meta+K" className={itemClass}>
            <PiMagnifyingGlass className="size-[18px]" aria-hidden="true" />
          </button>
        </RailTip>
        <RailTip label="Recent files">
          <Link href="/recent-files" onClick={onNavigate} data-active={pathname === "/recent-files"} aria-label="Recent files" className={cn(itemClass, "[@media(max-height:640px)]:hidden")}>
            <PiClockCounterClockwise className="size-[18px]" aria-hidden="true" />
          </Link>
        </RailTip>
        <RailTip label="Starred">
          <Link href="/starred" onClick={onNavigate} data-active={pathname === "/starred"} aria-label="Starred" className={itemClass}>
            <PiStar className="size-[18px]" aria-hidden="true" />
          </Link>
        </RailTip>
        <RailTip label="Source code on GitHub">
          <a href={BRAND.repository} target="_blank" rel="noreferrer" aria-label="Source code on GitHub" className={cn(itemClass, "[@media(max-height:640px)]:hidden")}>
            <PiGithubLogo className="size-[18px]" aria-hidden="true" />
          </a>
        </RailTip>
        {/* Theme, Boring Mode, file memory and offline use; the menu opens beside the rail. */}
        <WorkspaceSettings side="right" align="end" triggerClassName={cn(itemClass, "data-[state=open]:bg-sidebar-accent data-[state=open]:text-foreground")}
          wrapTrigger={(trigger) => <RailTip label="Settings">{trigger}</RailTip>} />
      </nav>
    </TooltipProvider>
  )
}

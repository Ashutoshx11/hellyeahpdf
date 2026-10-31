"use client"

import { useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { PiStar, PiStarFill } from "react-icons/pi"

import { getWorkspaceRoute, hubTools } from "@/lib/navigation/workspace-routes"
import { parseStarred, starredSnapshot, subscribeToLibrary, toggleStarred } from "@/lib/workspace/library"

/** Star the tool you're on; starred tools are listed on the Starred page. Hidden on non-tool pages. */
export function StarTool() {
  const pathname = usePathname()
  const route = getWorkspaceRoute(pathname)
  const starred = parseStarred(useSyncExternalStore(subscribeToLibrary, starredSnapshot, () => "[]"))
  if (!route || !pathname.startsWith("/tools/") || route.planned || hubTools(route).length) return null
  const isStarred = starred.includes(pathname)
  const label = isStarred ? `Remove ${route.title} from Starred` : `Star ${route.title}`
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={isStarred} onClick={() => toggleStarred(pathname)} className="flex size-7 items-center justify-center rounded-md text-foreground transition-none hover:bg-muted/50">
      {isStarred ? <PiStarFill className="size-4 text-amber-500" aria-hidden="true" /> : <PiStar className="size-4" aria-hidden="true" />}
    </button>
  )
}

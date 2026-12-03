"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import { PiArrowUpRight, PiClockCounterClockwise, PiFile, PiStar, PiTrash } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ToolCard } from "@/components/registry/tool-card"
import { toolGridClassName } from "@/components/workspace/page-layout"
import { toolForRoute } from "@/lib/registry"
import { getWorkspaceRoute, type WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import {
  clearHistory, historyEnabledSnapshot, historySnapshot, parseHistory, parseStarred, setHistoryEnabled, starredSnapshot, subscribeToLibrary, toggleStarred,
} from "@/lib/workspace/library"
import { ActionButton } from "@/components/ui/action-button"

function Header({ route }: { route: WorkspaceRoute }) {
  return (
    <header className="border-b border-border pb-8">
      <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
      <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
      <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
    </header>
  )
}

function Empty({ icon: Icon, title, text }: { icon: typeof PiStar; title: string; text: string }) {
  return (
    <div className="placeholder-panel mt-8 flex min-h-72 flex-col items-center justify-center rounded-3xl p-6 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Icon className="size-4" aria-hidden="true" /></span>
      <h2 className="mt-4 text-sm font-medium">{title}</h2>
      <p className="mt-2 max-w-sm text-xs leading-5 text-muted-foreground">{text}</p>
      <Link href="/dashboard" className="mt-5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium hover:bg-accent">Browse tools</Link>
    </div>
  )
}

export function StarredPage({ route }: { route: WorkspaceRoute }) {
  const starred = parseStarred(useSyncExternalStore(subscribeToLibrary, starredSnapshot, () => "[]"))
  const tools = starred.map((path) => getWorkspaceRoute(path)!).filter(Boolean)
  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      <Header route={route} />
      {tools.length ? (
        <ul className={`mt-10 ${toolGridClassName}`}>
          {tools.map((tool) => {
            const registered = toolForRoute(tool.path)
            return (
              <li key={tool.path}>
                <ToolCard
                  name={tool.title}
                  description={tool.description}
                  icon={registered?.icon ?? PiStar}
                  href={tool.path}
                  action={<button type="button" onClick={() => toggleStarred(tool.path)} aria-label={`Remove ${tool.title} from Starred`} className="rounded-full border border-border bg-background/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur hover:text-foreground">Remove</button>}
                />
              </li>
            )
          })}
        </ul>
      ) : (
        <Empty icon={PiStar} title="No starred tools yet" text="Open a tool and press the star in the top bar to keep it here." />
      )}
    </div>
  )
}

/** The icon of the tool a file came from, so a clip from Compress Video shows a video tool, not a document. */
function EntryIcon({ path }: { path: string }) {
  const tool = toolForRoute(path)
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60 text-muted-foreground">
      {tool ? <RegistryIcon name={tool.icon} className="size-4" /> : <PiFile className="size-4" aria-hidden="true" />}
    </span>
  )
}

const timeFormat =new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

export function RecentFilesPage({ route }: { route: WorkspaceRoute }) {
  const history = parseHistory(useSyncExternalStore(subscribeToLibrary, historySnapshot, () => "[]"))
  const enabled = useSyncExternalStore(subscribeToLibrary, historyEnabledSnapshot, () => true)
  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      <Header route={route} />
      {/* The helper text sits under its checkbox, so on a phone it reads as a paragraph, not a narrow column. */}
      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-border bg-card/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <label className="flex min-h-8 items-center gap-2 text-[12px] font-medium text-foreground">
            <input type="checkbox" checked={enabled} onChange={(event) => setHistoryEnabled(event.target.checked)} aria-describedby="history-note" className="size-4 shrink-0" />
            Remember the names of files I download
          </label>
          <p id="history-note" className="pl-6 text-[11px] leading-4 text-muted-foreground">Only names, tools and times are kept, in this browser. The files themselves are never stored.</p>
        </div>
        {history.length > 0 && <ActionButton tone="secondary" size="sm" className="self-start sm:self-center" onClick={clearHistory}><PiTrash className="size-3.5" aria-hidden="true" /> Clear history</ActionButton>}
      </div>
      {history.length ? (
        <ol className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card/50" aria-label="Recently downloaded files">
          {history.map((entry) => (
            <li key={`${entry.path}-${entry.fileName}-${entry.at}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <EntryIcon path={entry.path} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{entry.fileName}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{entry.title} · <time dateTime={entry.at}>{timeFormat.format(new Date(entry.at))}</time></span>
              </span>
              <Link href={entry.path} className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-medium hover:bg-accent">Open {entry.title} <PiArrowUpRight className="size-3" aria-hidden="true" /></Link>
            </li>
          ))}
        </ol>
      ) : (
        <Empty icon={PiClockCounterClockwise} title={enabled ? "Nothing downloaded yet" : "History is off"} text={enabled ? "Files you download from any tool will be listed here, so you can get back to the tool you used." : "Turn it on above to list the names of files you download here."} />
      )}
    </div>
  )
}

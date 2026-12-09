"use client"

import * as React from "react"
import Link from "next/link"
import { PiLayout, PiPencilSimpleLine, PiPlus } from "react-icons/pi"

import { announceDesignIntent, currentDesignSnapshot, DESIGN_PATH, DESIGN_TEMPLATES, designLinks, parseCurrentDesign, subscribeToCurrentDesign } from "@/lib/design/catalog"

/**
 * Screenshot Studio's part of the sidebar: the design that's open (kept on this device), a new one, and the templates, each
 * opening the editor. Read from this browser's storage; nothing is fetched.
 */
export function DesignSidebar({ query, pathname, onNavigate, linkClassName, headingClassName }: {
  query: string; pathname: string; onNavigate: () => void; linkClassName: string; headingClassName: string
}) {
  const snapshot = React.useSyncExternalStore(subscribeToCurrentDesign, currentDesignSnapshot, () => "")
  const current = React.useMemo(() => parseCurrentDesign(snapshot), [snapshot])
  const matches = (...texts: string[]) => !query || texts.some((text) => text.toLowerCase().includes(query))
  const templates = DESIGN_TEMPLATES.filter((template) => matches(template.label, template.hint))
  const inEditor = pathname === DESIGN_PATH || pathname === "/tools/design-editor"

  // Following a link while the editor is open only changes the hash, so the editor is told to look.
  const follow = () => {
    onNavigate()
    if (inEditor) announceDesignIntent()
  }

  return (
    <>
      <div className={headingClassName}>Designs</div>
      <ul className="flex w-full min-w-0 flex-col gap-0.5">
        {current && matches(current.name) && (
          <li>
            <Link href={inEditor ? pathname : designLinks.open()} onClick={onNavigate} className={linkClassName} title={`${current.name} · ${current.width} × ${current.height}`}>
              <PiPencilSimpleLine className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{current.name}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{current.width}×{current.height}</span>
            </Link>
          </li>
        )}
        {!query && (
          <li>
            <Link href={designLinks.new()} onClick={follow} className={linkClassName}>
              <PiPlus className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">New design</span>
            </Link>
          </li>
        )}
      </ul>
      {templates.length > 0 && (
        <>
          <div className={headingClassName}>Templates</div>
          <ul className="flex w-full min-w-0 flex-col gap-0.5" data-testid="design-sidebar-templates">
            {templates.map((template) => (
              <li key={template.id}>
                <Link href={designLinks.template(template.id)} onClick={follow} className={linkClassName} title={template.hint}>
                  <PiLayout className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{template.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

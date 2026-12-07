"use client"

import * as React from "react"
import { EyeOff, FilePen, HardDrive, Monitor, MonitorDown, Moon, SlidersHorizontal, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { canOfferInstall, useInstallState } from "@/components/workspace/install-app"
import { OfflineSetting } from "@/components/workspace/offline-support"
import { installApp } from "@/lib/workspace/install-app"
import { asksForFileName, setAsksForFileName, subscribeToAskFileName } from "@/lib/document-runtime/exports/download-name"
import { keepsFilesAfterReload, setKeepFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

const BORING_MODE_KEY = "hell-yeah-pdf-boring-mode"

function applyBoringMode(isBoring: boolean) {
  document.documentElement.classList.toggle("boring-mode", isBoring)
  document.documentElement.classList.toggle("expressive-mode", !isBoring)
}

type WorkspaceSettingsProps = {
  /** Classes for the button, so it can sit in the corner or in the studio rail. */
  triggerClassName?: string
  /** Where the menu opens from the button. */
  side?: "top" | "right" | "bottom" | "left"
  align?: "start" | "center" | "end"
  /** Wraps the button, for example in the rail's tooltip. */
  wrapTrigger?: (trigger: React.ReactElement) => React.ReactElement
}

export function WorkspaceSettings({ triggerClassName, side = "bottom", align = "end", wrapTrigger }: WorkspaceSettingsProps = {}) {
  const { theme, setTheme } = useTheme()
  const [boringMode, setBoringMode] = React.useState(() => {
    if (typeof window === "undefined") return true
    const savedValue = window.localStorage.getItem(BORING_MODE_KEY)
    return savedValue === null ? true : savedValue !== "false"
  })

  React.useEffect(() => {
    applyBoringMode(boringMode)
  }, [boringMode])

  function toggleBoringMode() {
    const nextValue = !boringMode
    setBoringMode(nextValue)
    window.localStorage.setItem(BORING_MODE_KEY, String(nextValue))
  }

  const themeOptions = [
    { value: "light", label: "Light theme", icon: Sun },
    { value: "system", label: "System theme", icon: Monitor },
    { value: "dark", label: "Dark theme", icon: Moon },
  ]

  return (
    <DropdownMenu>
      {(wrapTrigger ?? ((trigger) => trigger))(
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Workspace settings"
            className={triggerClassName ?? "flex size-7 items-center justify-center rounded-md text-foreground transition-none hover:bg-muted/50 data-[state=open]:bg-muted/60"}
          >
            <SlidersHorizontal className={triggerClassName ? "size-[18px]" : "size-4"} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>,
      )}

      <DropdownMenuContent side={side} align={align} sideOffset={8} className="w-[232px] rounded-xl border-border bg-popover/96 p-2 shadow-[0_18px_50px_rgba(0,0,0,0.32)] backdrop-blur-xl">
        <div className="flex h-9 items-center justify-between gap-3 px-1.5">
          <span className="text-[13px] font-medium">Theme</span>
          <div className="flex items-center rounded-full border border-border bg-background/70 p-0.5" role="radiogroup" aria-label="Color theme">
            {themeOptions.map((option) => {
              const isActive = theme === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  aria-label={option.label}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setTheme(option.value)
                  }}
                  className={`flex size-7 items-center justify-center rounded-full transition-colors ${isActive ? "bg-foreground text-background shadow-xs font-medium" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <option.icon className="size-3.5" aria-hidden="true" />
                </button>
              )
            })}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={boringMode}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            toggleBoringMode()
          }}
          className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors hover:bg-muted/70 hover:text-foreground"
        >
          <EyeOff className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="flex-1">Boring Mode</span>
          <span className={`relative h-5 w-9 rounded-full border transition-colors ${boringMode ? "border-transparent bg-foreground" : "border-border bg-muted"}`} aria-hidden="true">
            <span className={`absolute top-0.5 size-4 rounded-full shadow-sm transition-[left,background-color] ${boringMode ? "left-[17px] bg-background" : "left-0.5 bg-foreground"}`} />
          </span>
        </button>
        <KeepFilesSetting />
        <AskFileNameSetting />
        <OfflineSetting />
        <InstallSetting />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Tools keep their files in this browser's IndexedDB so a reload doesn't lose them; off deletes them. */
function KeepFilesSetting() {
  const enabled = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      title="Tools keep their files in this browser so a reload doesn't lose them. Turning this off deletes them."
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void setKeepFilesAfterReload(!enabled)
      }}
      className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors hover:bg-muted/70 hover:text-foreground"
    >
      <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="flex-1">Keep files after reload</span>
      <span className={`relative h-5 w-9 rounded-full border transition-colors ${enabled ? "border-transparent bg-foreground" : "border-border bg-muted"}`} aria-hidden="true">
        <span className={`absolute top-0.5 size-4 rounded-full shadow-sm transition-[left,background-color] ${enabled ? "left-[17px] bg-background" : "left-0.5 bg-foreground"}`} />
      </span>
    </button>
  )
}

/** On by default: each download asks for a name first. Off, downloads keep the tool's suggested name. */
function AskFileNameSetting() {
  const enabled = React.useSyncExternalStore(subscribeToAskFileName, asksForFileName, () => true)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      title="Name each file as it downloads. Escape keeps the suggested name."
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setAsksForFileName(!enabled)
      }}
      className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors hover:bg-muted/70 hover:text-foreground"
    >
      <FilePen className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="flex-1">Ask for a file name when downloading</span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${enabled ? "border-transparent bg-foreground" : "border-border bg-muted"}`} aria-hidden="true">
        <span className={`absolute top-0.5 size-4 rounded-full shadow-sm transition-[left,background-color] ${enabled ? "left-[17px] bg-background" : "left-0.5 bg-foreground"}`} />
      </span>
    </button>
  )
}

/** Installs the site as an app, where the browser allows it. Hidden once it's installed. */
function InstallSetting() {
  const state = useInstallState()
  if (!canOfferInstall(state)) return null
  return (
    // A menu item, so the menu closes before the browser's install dialog (or Safari's instructions) opens.
    <DropdownMenuItem onSelect={() => void installApp()} className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-[13px]">
      <MonitorDown className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="flex-1">Install as an app</span>
    </DropdownMenuItem>
  )
}

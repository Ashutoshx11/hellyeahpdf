"use client"

import * as React from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { usePathname } from "next/navigation"
import { PiDownloadSimple, PiExport, PiPlusSquare, PiX } from "react-icons/pi"

import { installApp, installGuideOpen, installState, setInstallGuideOpen, subscribeToInstall } from "@/lib/workspace/install-app"

/** Whether the site can be installed here, and how. "unknown" until the page is running in the browser. */
export function useInstallState() {
  return React.useSyncExternalStore(subscribeToInstall, installState, () => "unknown" as const)
}

/** True when there's something to offer: the browser's install dialog, or instructions for Safari. */
export const canOfferInstall = (state: ReturnType<typeof useInstallState>) => state === "prompt" || state === "ios" || state === "safari"

/** "Install app" in the top-right corner of the home page. Elsewhere it's in the settings menu and search, so editors keep the corner clear. */
export function InstallAppButton() {
  const pathname = usePathname()
  const state = useInstallState()
  if (!canOfferInstall(state) || pathname !== "/dashboard") return null
  return (
    <button
      type="button"
      onClick={() => void installApp()}
      title="Install HellYeah as an app"
      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-muted/50 active:scale-95 motion-reduce:transform-none"
    >
      <PiDownloadSimple className="size-4" aria-hidden="true" />
      Install app
    </button>
  )
}

/** Where Safari keeps its install command, since it gives the page no dialog to show. Mounted once by the shell. */
export function InstallGuide() {
  const open = React.useSyncExternalStore(subscribeToInstall, installGuideOpen, () => false)
  const state = useInstallState()
  const ios = state === "ios"
  return (
    <Dialog.Root open={open} onOpenChange={setInstallGuideOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[3px]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-card p-5 shadow-xl outline-none">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-base font-semibold">Install HellYeah</Dialog.Title>
            <Dialog.Close aria-label="Close" className="-mt-1 -mr-1 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground">
              <PiX className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
            It opens in its own window, like any other app. Your files still never leave this device.
          </Dialog.Description>
          <ol className="mt-4 space-y-2.5 text-[13px]">
            {ios ? (
              <>
                <Step number={1}>Tap <Key icon={PiExport}>Share</Key> in the browser&rsquo;s toolbar.</Step>
                <Step number={2}>Choose <Key icon={PiPlusSquare}>Add to Home Screen</Key>.</Step>
              </>
            ) : (
              <>
                <Step number={1}>Open the <Key>File</Key> menu in Safari&rsquo;s menu bar.</Step>
                <Step number={2}>Choose <Key>Add to Dock…</Key></Step>
              </>
            )}
          </ol>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Step({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold tabular-nums">{number}</span>
      <span>{children}</span>
    </li>
  )
}

function Key({ icon: Icon, children }: { icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 font-medium">
      {Icon && <Icon className="size-3.5" aria-hidden="true" />}
      {children}
    </span>
  )
}

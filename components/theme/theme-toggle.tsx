"use client"

import { useSyncExternalStore } from "react"
import { PiMoon, PiSun } from "react-icons/pi"
import { useTheme } from "next-themes"

const subscribe = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  // The server cannot know LocalStorage's theme. Match its first render before
  // switching the icon/label to the resolved client preference after hydration.
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  const isDark = !hydrated || resolvedTheme !== "light"

  return (
    <button
      type="button"
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className="flex size-7 items-center justify-center rounded-md text-foreground transition-none hover:bg-muted/50"
    >
      {isDark ? <PiSun className="size-4" aria-hidden="true" /> : <PiMoon className="size-4" aria-hidden="true" />}
    </button>
  )
}

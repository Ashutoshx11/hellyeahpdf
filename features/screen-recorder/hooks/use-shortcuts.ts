"use client"

import * as React from "react"

import { DEFAULT_SHORTCUTS, getShortcuts, subscribeToShortcuts, type ShortcutsConfig } from "../lib/shortcuts"

/** The editor's shortcuts as chosen in this browser; every component using it updates when one is rebound. */
export function useShortcuts(): ShortcutsConfig {
  return React.useSyncExternalStore(subscribeToShortcuts, getShortcuts, () => DEFAULT_SHORTCUTS)
}

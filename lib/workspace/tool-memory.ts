"use client"

import * as React from "react"

// Each tool's files, settings and last result stay in memory while moving between tools in this tab, so
// stepping away to check something doesn't empty a tool. Nothing is written to storage: a reload or
// closing the tab clears it, and the files still never leave the device.
const memory = new Map<string, unknown>()

/**
 * `useState` that survives the tool unmounting. `keep` trims what is remembered, for example dropping a
 * job that was still running when the tool was left (its worker is gone by then).
 */
export function useToolMemory<T>(key: string, initial: T | (() => T), keep?: (value: T) => T) {
  const [value, setValue] = React.useState<T>(() => memory.has(key) ? memory.get(key) as T : typeof initial === "function" ? (initial as () => T)() : initial)
  const keepRef = React.useRef(keep)
  React.useEffect(() => { keepRef.current = keep })
  React.useEffect(() => { memory.set(key, keepRef.current ? keepRef.current(value) : value) }, [key, value])
  return [value, setValue] as const
}

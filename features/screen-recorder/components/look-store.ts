"use client"

import * as React from "react"

/**
 * Whether the preview is in crop mode (the whole recording shown with handles on the crop). The Look panel turns it
 * on and off; the stage shows it. Kept outside the document, so it isn't saved or undone.
 */
let cropping = false
const listeners = new Set<() => void>()

export function setCropping(value: boolean) {
  if (value === cropping) return
  cropping = value
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useCropping = () => React.useSyncExternalStore(subscribe, () => cropping, () => false)

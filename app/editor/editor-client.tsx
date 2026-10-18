"use client"

import dynamic from "next/dynamic"
import { useTheme } from "next-themes"

const Whiteboard = dynamic(() => import("@/components/canvas/Whiteboard"), { ssr: false })

export function EditorClient() {
  const { resolvedTheme } = useTheme()
  return <Whiteboard theme={resolvedTheme === "light" ? "light" : "dark"} />
}

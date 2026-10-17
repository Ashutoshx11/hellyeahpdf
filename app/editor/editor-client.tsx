"use client"

import dynamic from "next/dynamic"

const Whiteboard = dynamic(() => import("@/components/canvas/Whiteboard"), { ssr: false })

export function EditorClient() {
  return <Whiteboard theme="dark" />
}

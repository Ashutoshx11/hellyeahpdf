"use client"

import dynamic from "next/dynamic"
import { use } from "react"

const Whiteboard = dynamic(
  () => import("@/components/canvas/Whiteboard"),
  { ssr: false }
)

export default function RoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex-1 relative">
        <Whiteboard roomId={slug} theme="dark" />
      </div>
    </div>
  )
}

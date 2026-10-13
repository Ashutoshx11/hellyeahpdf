"use client"

import dynamic from "next/dynamic"
import { use } from "react"

const Canvas = dynamic(
  () => import("@/components/canvas/Canvas"),
  { ssr: false }
)

export default function RoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex-1 relative">
        <Canvas showGrid={true} theme="dark" />
      </div>
    </div>
  )
}

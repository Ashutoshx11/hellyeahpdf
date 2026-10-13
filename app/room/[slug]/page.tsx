"use client"

import dynamic from "next/dynamic"
import Script from "next/script"
import { use } from "react"

const ExcalidrawWrapper = dynamic(
  () => import("@/components/excalidraw-wrapper"),
  { ssr: false }
)

export default function RoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)

  return (
    <div className="h-screen w-screen">
      <Script id="excalidraw-assets" strategy="beforeInteractive">
        {`window["EXCALIDRAW_ASSET_PATH"] = window.origin;`}
      </Script>
      <ExcalidrawWrapper roomId={slug} />
    </div>
  )
}

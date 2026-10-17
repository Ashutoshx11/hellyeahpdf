import type { Metadata } from "next"

import { EditorClient } from "./editor-client"

export const metadata: Metadata = {
  title: "Editor · Hell Yeah PDF",
}

export default function EditorPage() {
  return (
    <div className="h-svh w-full overflow-hidden">
      <EditorClient />
    </div>
  )
}

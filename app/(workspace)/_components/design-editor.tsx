"use client"

import dynamic from "next/dynamic"

import { DesignEditorPage } from "@/features/design-editor/components/design-editor-page"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

// Background removal comes from the Image Studio (ISNet, Apache-2.0, run on this device after a download prompt). It
// is composed here, so neither feature depends on the other, and loaded only when it's opened.
const DesignCutout = dynamic(() => import("./design-cutout").then((m) => m.DesignCutout))

/** The Screenshot Editor with the app's other tools plugged in. Both /design and /tools/design-editor show it. */
export function DesignEditor({ route }: { route: WorkspaceRoute }) {
  return <DesignEditorPage route={route} Cutout={DesignCutout} />
}

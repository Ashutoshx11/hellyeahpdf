"use client"

import { WorkflowEditor } from "./workflow-editor"

/**
 * The Workflow Builder: a node editor filling the workspace. Saved workflows and templates are listed on
 * Workflow Studio's home (/workflow), which links here with what to open in the hash.
 *
 * It takes the height the workspace gives it (not the window's): on phones the workspace already starts below
 * the floating menu button, and a window-tall editor would push its bottom edge, zoom controls and sheets off screen.
 */
export function WorkflowBuilderPage() {
  return (
    <div className="flex h-full min-h-[480px] flex-col px-2 pt-1 pb-2 font-sans md:pt-10 md:pr-3 md:pb-3 md:pl-0">
      <WorkflowEditor />
    </div>
  )
}

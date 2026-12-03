"use client"

import { WorkflowEditor } from "./workflow-editor"

/**
 * The Workflow Builder: a node editor filling the workspace. Saved workflows and templates are listed on
 * Workflow Studio's home (/workflow), which links here with what to open in the hash.
 */
export function WorkflowBuilderPage() {
  return (
    <div className="flex h-svh min-h-[520px] flex-col px-2 pt-12 pb-2 font-sans md:pt-10 md:pr-3 md:pb-3 md:pl-0">
      <WorkflowEditor />
    </div>
  )
}

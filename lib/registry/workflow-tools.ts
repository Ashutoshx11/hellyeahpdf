import type { Tool } from "./types.ts"

/** Workflow Studio: the node builder that chains the other studios' tools. */
export const workflowTools: Tool[] = [
  {
    id: "workflow-builder", studio: "workflow", category: "workflow-build", name: "Workflow Builder",
    description: "Connect PDF and image tools into a workflow, then run it on many files at once.",
    icon: "PiTreeStructure", route: "/tools/workflow-builder",
    inputs: ["pdf", "image"], outputs: ["pdf", "image", "zip", "txt"],
    engine: ["pdf-lib", "qpdf", "pdfjs", "tesseract", "canvas"], execution: "local", requires: ["web-workers"], batch: true, workflow: false,
    keywords: ["automation", "batch", "pipeline", "recipe", "nodes", "chain", "workflow"], status: "available",
  },
]

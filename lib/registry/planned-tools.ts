import type { Engine, FileFormat, IconName, StudioId, Tool } from "./types.ts"

/** On the roadmap: shown on studio pages as planned, with no page or button until they work. */
function planned(studio: StudioId, category: string, id: string, name: string, description: string, icon: IconName, inputs: FileFormat[], outputs: FileFormat[], engine: Engine[], keywords: string[]): Tool {
  return { id, studio, category, name, description, icon, inputs, outputs, engine, execution: "local", requires: [], batch: false, workflow: false, keywords, status: "planned" }
}

const VID: FileFormat[] = ["video"]

export const plannedTools: Tool[] = [
  planned("motion", "motion-animate", "keyframe-animator", "Keyframe Animator", "Animate anything with keyframes.", "PiPath", ["svg", "image"], VID, ["webcodecs"], ["keyframes"]),
  planned("motion", "motion-animate", "logo-animation", "Logo Animation", "Animated logo reveals.", "PiSealCheck", ["svg", "image"], VID, ["webcodecs"], ["logo reveal"]),
  planned("motion", "motion-animate", "svg-animation", "SVG Animation", "Animate SVG paths and shapes.", "PiBezierCurve", ["svg"], ["svg", "video"], ["browser"], ["svg motion"]),
  planned("motion", "motion-templates", "lottie-editor", "Lottie Editor", "Edit Lottie animations.", "PiLightning", ["json"], ["json"], ["browser"], ["lottie"]),
  planned("motion", "motion-templates", "animated-background", "Animated Backgrounds", "Looping backgrounds for videos and sites.", "PiGradient", ["none"], VID, ["webcodecs"], ["loop", "background"]),
]

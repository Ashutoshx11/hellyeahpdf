import {
  DocumentJobError,
  documentError,
  isRecord,
  validatePdfJobRequest,
  validatePdfSources,
  type DocumentArtifact,
  type DocumentError,
  type PdfJobRequest,
  type PdfJobResult,
  type PdfOperationOptions,
  type PdfSource,
} from "../../../lib/document-runtime/contracts.ts"

/** Operations a recipe may chain. Each takes one PDF; only split may end the chain with several files. */
export type RecipeStep = Extract<PdfOperationOptions, {
  operation: "pdf.rotate" | "pdf.organize" | "pdf.flip" | "pdf.crop" | "pdf.pages-per-sheet" | "pdf.optimize" | "pdf.split"
}>
export type RecipeOperation = RecipeStep["operation"]
export type RecipeMode = "combine" | "each"

export type PdfRecipe = {
  schemaVersion: 1
  id: string
  name: string
  mode: RecipeMode
  steps: RecipeStep[]
  savedAt: string
}

export const RECIPE_LIMITS = { maximumSteps: 12, maximumSaved: 20 } as const

export const RECIPE_STEPS: Record<RecipeOperation, { name: string; description: string; defaults: RecipeStep; endsChain?: true }> = {
  "pdf.rotate": { name: "Rotate pages", description: "Turn every page clockwise.", defaults: { operation: "pdf.rotate", rotation: 90 } },
  "pdf.organize": { name: "Choose page order", description: "Reorder, drop or repeat pages.", defaults: { operation: "pdf.organize", order: "1-2" } },
  "pdf.flip": { name: "Flip / mirror", description: "Mirror every page.", defaults: { operation: "pdf.flip", direction: "horizontal" } },
  "pdf.crop": { name: "Crop & resize", description: "Trim margins or fit to a paper size.", defaults: { operation: "pdf.crop", marginMm: 0, pageSize: "a4" } },
  "pdf.pages-per-sheet": { name: "Pages per sheet", description: "Put 2 or 4 pages on each A4 sheet.", defaults: { operation: "pdf.pages-per-sheet", perSheet: 2 } },
  "pdf.optimize": { name: "Compress", description: "Shrink photos and scans, or tidy structure only.", defaults: { operation: "pdf.optimize", level: "balanced" } },
  "pdf.split": { name: "Split", description: "Split into separate PDFs (ZIP). Must be last.", defaults: { operation: "pdf.split", mode: "every", ranges: "" }, endsChain: true },
}

const recipeOperations = new Set<string>(Object.keys(RECIPE_STEPS))

// The worker contract is the single source of truth for options, so recipes are checked against it.
const placeholderSource = (): PdfSource => ({ id: "recipe-check", file: new File(["%PDF"], "check.pdf", { type: "application/pdf" }) })

function stepProblem(step: unknown): string | null {
  if (!isRecord(step) || !recipeOperations.has(String(step.operation))) return "This step is not supported."
  try {
    validatePdfJobRequest({ version: 1, jobId: "check", sessionId: "check", revision: 0, sources: [placeholderSource()], ...step })
    return null
  } catch (error) {
    return documentError(error).message
  }
}

/** Every problem that would stop this recipe, found before any PDF is read. */
export function recipeProblems(recipe: Pick<PdfRecipe, "name" | "mode" | "steps">, inputs: PdfSource[] | null = null) {
  const problems: string[] = []
  if (!recipe.name.trim()) problems.push("Give the recipe a name.")
  if (recipe.steps.length > RECIPE_LIMITS.maximumSteps) problems.push(`Use at most ${RECIPE_LIMITS.maximumSteps} steps.`)
  const mergesOnly = recipe.mode === "combine" && (inputs?.length ?? 0) > 1
  if (!recipe.steps.length && !mergesOnly) problems.push("Add at least one step.")
  recipe.steps.forEach((step, index) => {
    const problem = stepProblem(step)
    if (problem) problems.push(`Step ${index + 1}: ${problem}`)
    else if (RECIPE_STEPS[step.operation].endsChain && index !== recipe.steps.length - 1) problems.push(`Step ${index + 1}: ${RECIPE_STEPS[step.operation].name} must be the last step.`)
    else if (RECIPE_STEPS[step.operation].endsChain && recipe.mode === "each") problems.push(`Step ${index + 1}: ${RECIPE_STEPS[step.operation].name} can’t be used when each PDF is processed separately.`)
  })
  if (inputs) {
    try { validatePdfSources(inputs) } catch (error) { problems.push(documentError(error).message) }
  }
  return problems
}

export function slug(value: string) {
  return value.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "recipe"
}

function stem(fileName: string) {
  return fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

export type LoadedRecipe = PdfRecipe & { droppedSteps: number }

function rawList(raw: string | null): unknown[] {
  try {
    const parsed = JSON.parse(raw ?? "[]")
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function isRecipeEnvelope(item: unknown): item is Record<string, unknown> & { id: string } {
  return isRecord(item) && item.schemaVersion === 1 && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.savedAt === "string" && (item.mode === "combine" || item.mode === "each") && Array.isArray(item.steps)
}

/**
 * Reads saved recipes. Like BentoPDF's loader, steps this version cannot run are left out (and counted)
 * instead of rejecting the whole recipe; entries that aren't recipes at all are skipped, not rewritten.
 */
export function parseRecipes(raw: string | null): LoadedRecipe[] {
  return rawList(raw).filter(isRecipeEnvelope).map((item) => {
    const stored = item.steps as unknown[]
    const steps = stored.filter((step): step is RecipeStep => stepProblem(step) === null)
    return { schemaVersion: 1, id: item.id, name: String(item.name), mode: item.mode as RecipeMode, savedAt: String(item.savedAt), steps, droppedSteps: stored.length - steps.length }
  })
}

/** Saves or replaces one recipe while keeping every other stored entry exactly as it was. */
export function upsertRecipe(raw: string | null, recipe: PdfRecipe) {
  const others = rawList(raw).filter((item) => !(isRecipeEnvelope(item) && item.id === recipe.id))
  const stored: PdfRecipe = { schemaVersion: 1, id: recipe.id, name: recipe.name.trim(), mode: recipe.mode, steps: recipe.steps, savedAt: recipe.savedAt }
  const recipes = others.filter(isRecipeEnvelope)
  if (recipes.length >= RECIPE_LIMITS.maximumSaved) throw new DocumentJobError("LIMIT_EXCEEDED", `You can keep up to ${RECIPE_LIMITS.maximumSaved} recipes. Delete one first.`)
  return JSON.stringify([stored, ...others])
}

export function removeRecipe(raw: string | null, id: string) {
  return JSON.stringify(rawList(raw).filter((item) => !(isRecipeEnvelope(item) && item.id === id)))
}

export type StepStatus = "waiting" | "running" | "completed" | "failed" | "cancelled" | "skipped"
export type RunUpdate = { input: number; step: number; status: StepStatus; error?: DocumentError }
export type RecipeOutput = { label: string; inputIds: string[]; artifact: DocumentArtifact | null; error: DocumentError | null; failedStep: number | null }
export type RunJob = (request: PdfJobRequest) => Promise<PdfJobResult>

/** The steps actually run for a lane: combining several PDFs adds a merge first. */
export function runSteps(recipe: Pick<PdfRecipe, "mode" | "steps">, inputCount: number): Array<PdfOperationOptions> {
  return recipe.mode === "combine" && inputCount > 1 ? [{ operation: "pdf.merge" }, ...recipe.steps] : [...recipe.steps]
}

function artifactOf(result: PdfJobResult) {
  if (!("artifact" in result)) throw new DocumentJobError("INVALID_OUTPUT", "A step returned an unexpected result. Please retry.")
  return result.artifact
}

async function runLane(lane: number, sources: PdfSource[], steps: PdfOperationOptions[], finalName: string, run: RunJob, onUpdate: (update: RunUpdate) => void, runId: string): Promise<RecipeOutput> {
  const inputIds = sources.map((source) => source.id)
  let current = sources
  let artifact: DocumentArtifact | null = null
  for (let index = 0; index < steps.length; index += 1) {
    onUpdate({ input: lane, step: index, status: "running" })
    try {
      artifact = artifactOf(await run({ version: 1, jobId: crypto.randomUUID(), sessionId: runId, revision: index, ...steps[index], sources: current } as PdfJobRequest))
    } catch (error) {
      const failure = documentError(error)
      onUpdate({ input: lane, step: index, status: failure.code === "CANCELLED" ? "cancelled" : "failed", error: failure })
      for (let rest = index + 1; rest < steps.length; rest += 1) onUpdate({ input: lane, step: rest, status: "skipped" })
      return { label: finalName, inputIds, artifact: null, error: failure, failedStep: index }
    }
    onUpdate({ input: lane, step: index, status: "completed" })
    // The intermediate result becomes the only input of the next step; the previous one can be released.
    current = [{ id: crypto.randomUUID(), file: new File([artifact.blob], artifact.fileName, { type: artifact.blob.type }) }]
  }
  if (!artifact) {
    const only = sources[0].file
    artifact = { blob: only, fileName: only.name, pageCount: 1, sourceIds: inputIds }
  }
  const extension = artifact.blob.type === "application/zip" ? "zip" : "pdf"
  return { label: finalName, inputIds, artifact: { ...artifact, fileName: `${finalName}.${extension}` }, error: null, failedStep: null }
}

/**
 * Runs a validated recipe. Combine mode makes one lane from all inputs; each mode makes one lane per
 * input and keeps going after a failure, so successful outputs stay downloadable.
 */
export async function runRecipe(recipe: PdfRecipe, inputs: PdfSource[], run: RunJob, onUpdate: (update: RunUpdate) => void, isCancelled: () => boolean = () => false) {
  const problems = recipeProblems(recipe, inputs)
  if (problems.length) throw new DocumentJobError("INVALID_REQUEST", problems[0])
  const runId = crypto.randomUUID()
  const name = slug(recipe.name)
  const lanes = recipe.mode === "combine" ? [inputs] : inputs.map((input) => [input])
  const outputs: RecipeOutput[] = []
  for (let lane = 0; lane < lanes.length; lane += 1) {
    const steps = runSteps(recipe, lanes[lane].length)
    if (isCancelled()) {
      steps.forEach((_, step) => onUpdate({ input: lane, step, status: "cancelled" }))
      outputs.push({ label: name, inputIds: lanes[lane].map((source) => source.id), artifact: null, error: { code: "CANCELLED", message: "Cancelled before this PDF started." }, failedStep: 0 })
      continue
    }
    const finalName = recipe.mode === "combine" ? name : `${stem(lanes[lane][0].file.name)}-${name}`
    outputs.push(await runLane(lane, lanes[lane], steps, finalName, run, onUpdate, runId))
  }
  return outputs
}

// Which TeX engine compiles a document. Plain data, so it is tested in Node.
import type { LatexEngineName } from "@/lib/document-runtime/convert/latex"

export type EngineChoice = "auto" | LatexEngineName
export const ENGINE_OPTIONS: Array<{ value: EngineChoice; label: string }> = [
  { value: "auto", label: "Automatic" },
  { value: "pdflatex", label: "pdfLaTeX" },
  { value: "xelatex", label: "XeLaTeX" },
]
/** Automatic picks XeLaTeX for documents written for it (system fonts, Unicode maths, polyglossia). */
export function engineFor(source: string, choice: EngineChoice): LatexEngineName {
  if (choice !== "auto") return choice
  const code = source.replace(/(^|[^\\])%.*$/gm, "$1")
  return /\\(usepackage|RequirePackage)\s*(\[[^\]]*\])?\s*\{[^}]*\b(fontspec|polyglossia|unicode-math|xeCJK|xltxtra|mathspec)\b/.test(code) ? "xelatex" : "pdflatex"
}

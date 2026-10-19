import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PDFDocument, StandardFonts, degrees } from "pdf-lib"

const directory = await mkdtemp(join(tmpdir(), "hell-yeah-pdf-merge-"))

async function createPdf(name, labels, width, rotation = 0) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  for (const [index, label] of labels.entries()) {
    const page = document.addPage([width + index * 10, 440])
    page.setRotation(degrees(rotation))
    page.drawText(label, { x: 32, y: 360, size: 30, font })
    page.drawText("Synthetic test document - no customer information", { x: 20, y: 32, size: 8, font })
  }
  await writeFile(join(directory, name), await document.save())
}

await createPdf("01-alpha.pdf", ["ALPHA - PAGE 1", "ALPHA - PAGE 2"], 320)
await createPdf("02-beta.pdf", ["BETA - PAGE 1"], 400)
await createPdf("03-rotated.pdf", ["ROTATED - PAGE 1"], 440, 90)
await writeFile(join(directory, "04-invalid.pdf"), "This deliberately is not a PDF. Use it to check error recovery.\n")

console.log(`Merge test files created in:\n${directory}`)
console.log("Select 01-alpha.pdf and 02-beta.pdf: expected output is ALPHA 1, ALPHA 2, BETA 1.")
console.log("Move beta above alpha and merge again: expected output is BETA 1, ALPHA 1, ALPHA 2.")
console.log("04-invalid.pdf is intentionally malformed. All files contain synthetic data only.")

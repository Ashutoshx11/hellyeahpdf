import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx"

import type { Block } from "../../../lib/document-runtime/text/layout.ts"

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" }

/** A real Word table, so rows and columns stay editable instead of becoming runs of spaces. */
function wordTable(block: Block) {
  const rows = block.rows ?? [[block.text]]
  const columns = Math.max(...rows.map((row) => row.length))
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((row, rowIndex) => new TableRow({
      tableHeader: rowIndex === 0,
      children: Array.from({ length: columns }, (_, index) => new TableCell({
        borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
        children: [new Paragraph({ children: [new TextRun({ text: row[index] ?? "", size: Math.round(block.fontSize * 2) })] })],
      })),
    })),
  })
}

/** A Word document with one section; each PDF page after the first starts on a new page. */
export async function writeDocx(pages: Block[][], title: string) {
  const children = pages.flatMap((blocks, pageIndex) => blocks.flatMap((block, index) => {
    const pageBreakBefore = pageIndex > 0 && index === 0
    if (block.kind === "table") {
      // A table can't start a page on its own, so an empty paragraph carries the break.
      return [...(pageBreakBefore ? [new Paragraph({ pageBreakBefore: true })] : []), wordTable(block), new Paragraph({ spacing: { after: 120 } })]
    }
    // "• point" becomes a real Word bullet; numbered items keep their own numbers as typed.
    const bullet = block.kind === "paragraph" ? /^[•▪◦\-–*]\s+/.exec(block.text) : null
    return [new Paragraph({
      children: [new TextRun({ text: bullet ? block.text.slice(bullet[0].length) : block.text, size: Math.round(block.fontSize * 2) })],
      ...(bullet ? { bullet: { level: 0 } } : {}),
      heading: block.kind === "heading" ? (block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2) : undefined,
      alignment: block.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT,
      pageBreakBefore,
      spacing: { after: 120 },
    })]
  }))
  const document = new Document({ title, creator: "HellYeah", sections: [{ children: children.length ? children : [new Paragraph("")] }] })
  return Packer.toBlob(document)
}

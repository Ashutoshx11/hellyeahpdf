import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx"

import type { Block } from "../../../lib/document-runtime/text/layout.ts"

/** A Word document with one section; each PDF page after the first starts on a new page. */
export async function writeDocx(pages: Block[][], title: string) {
  const paragraphs = pages.flatMap((blocks, pageIndex) => blocks.map((block, index) => new Paragraph({
    children: [new TextRun({ text: block.text, size: Math.round(block.fontSize * 2) })],
    heading: block.kind === "heading" ? (block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2) : undefined,
    alignment: block.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT,
    pageBreakBefore: pageIndex > 0 && index === 0,
    spacing: { after: 120 },
  })))
  const document = new Document({ title, creator: "Hell Yeah PDF", sections: [{ children: paragraphs.length ? paragraphs : [new Paragraph("")] }] })
  return Packer.toBlob(document)
}

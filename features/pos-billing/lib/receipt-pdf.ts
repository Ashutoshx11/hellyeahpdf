import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

import { pdfSafe } from "../../../lib/document-runtime/writers/pdf-text.ts"
import { calculatePosBill, type PosReceipt } from "../model/pos-billing.ts"

/** Writes a finalized receipt from its own captured shop, product and cart copies, never the live sale. */
export async function buildReceiptPdf(receipt: PosReceipt) {
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  const width = 255
  const height = Math.max(450, 330 + totals.lines.length * 38)
  const document = await PDFDocument.create()
  const page = document.addPage([width, height])
  const regular = await document.embedFont(StandardFonts.Courier)
  const bold = await document.embedFont(StandardFonts.CourierBold)
  const ink = rgb(0.08, 0.08, 0.09)
  const muted = rgb(0.42, 0.42, 0.44)
  let y = height - 30

  const draw = (value: string, x: number, size = 8, strong = false, color = ink) => page.drawText(pdfSafe(value), { x, y, size, font: strong ? bold : regular, color })
  const center = (value: string, size = 8, strong = false, color = ink) => {
    const font = strong ? bold : regular
    const text = pdfSafe(value)
    draw(text, Math.max(15, (width - font.widthOfTextAtSize(text, size)) / 2), size, strong, color)
  }
  const rule = () => page.drawLine({ start: { x: 16, y }, end: { x: width - 16, y }, thickness: 0.5, color: rgb(0.72, 0.72, 0.74) })

  center(receipt.shop.name.toUpperCase(), 13, true)
  y -= 17
  center(receipt.shop.tagline, 7, false, muted)
  y -= 13
  center(receipt.shop.address.slice(0, 58), 7, false, muted)
  y -= 11
  center(receipt.shop.phone, 7, false, muted)
  if (receipt.shop.gstin) { y -= 11; center(`GSTIN ${receipt.shop.gstin}`, 7, true, muted) }
  y -= 18
  rule()
  y -= 15
  draw("Bill", 16, 7, false, muted)
  draw(receipt.id, 138, 8, true)
  y -= 12
  draw("Date", 16, 7, false, muted)
  draw(new Date(receipt.createdAt).toLocaleString("en-IN"), 94, 7)
  if (receipt.draft.customerName) { y -= 12; draw("Customer", 16, 7, false, muted); draw(receipt.draft.customerName.slice(0, 24), 94, 7, true) }
  y -= 16
  rule()
  y -= 15
  draw("ITEM", 16, 7, true)
  draw("QTY", 151, 7, true)
  draw("AMOUNT", 194, 7, true)
  y -= 12
  rule()
  y -= 15
  totals.lines.forEach((line) => {
    draw(line.product.name.slice(0, 25), 16, 7, true)
    draw(String(line.quantity), 155, 7)
    draw(line.total.toFixed(2), 194, 7)
    y -= 11
    draw(`GST ${line.product.gstRate}% · HSN ${line.product.hsn || "—"}`, 16, 6, false, muted)
    y -= 18
  })
  rule()
  y -= 16
  const totalRow = (label: string, value: number, strong = false) => {
    draw(label, 92, strong ? 9 : 7, strong, strong ? ink : muted)
    draw(value.toFixed(2), 194, strong ? 9 : 7, strong)
    y -= strong ? 18 : 13
  }
  // The discount is already inside the taxable value, so it's shown first, then rows that add up to the total.
  if (totals.discount > 0.004) totalRow("Discount incl.", -totals.discount)
  totalRow("Taxable", totals.taxable)
  totalRow("CGST", totals.cgst)
  totalRow("SGST", totals.sgst)
  totalRow("TOTAL", totals.total, true)
  draw(`Paid via ${receipt.draft.paymentMethod}`, 16, 7, false, muted)
  y -= 20
  rule()
  y -= 18
  center(receipt.shop.footer, 8, true)
  y -= 14
  center("Generated locally by HellYeah", 6, false, muted)
  return document.save()
}

import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

import { pdfSafe, wrapText } from "../../../lib/document-runtime/writers/pdf-text.ts"
import { amountInWords, calculateGstInvoice, stateName, type GstBuyer, type GstInvoiceData, type GstSeller } from "../model/gst-invoice.ts"

/** "2026-12-02" (from a date input) → "02/12/2026", the DD/MM/YYYY form used on Indian invoices. */
export function indianDate(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso || "—"
}


/** Writes the invoice from one captured snapshot; totals come from that same snapshot so the PDF cannot disagree with it. */
export async function buildInvoicePdf(data: GstInvoiceData) {
  const totals = calculateGstInvoice(data)
  const document = await PDFDocument.create()
  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  const pageSize: [number, number] = [595.28, 841.89]
  let page = document.addPage(pageSize)
  let y = 801
  const margin = 42
  const ink = rgb(0.09, 0.09, 0.1)
  const muted = rgb(0.38, 0.39, 0.42)
  const rule = rgb(0.84, 0.85, 0.87)

  const draw = (value: string, x: number, size = 9, strong = false, color = ink) => {
    page.drawText(pdfSafe(value), { x, y, size, font: strong ? bold : regular, color })
  }
  const nextPage = () => {
    page = document.addPage(pageSize)
    y = 801
  }
  const line = (offset = 0) => page.drawLine({ start: { x: margin, y: y + offset }, end: { x: pageSize[0] - margin, y: y + offset }, thickness: 0.6, color: rule })
  const address = (party: GstSeller | GstBuyer) => [party.address1, party.address2, party.city, stateName(party.stateCode), party.pin].filter(Boolean).join(", ")

  // The invoice type is printed on the right; it is never a stand-in for a missing business name.
  draw(data.seller.tradeName || data.seller.legalName, margin, 20, true)
  draw(data.invoice.invoiceType.toUpperCase(), 430, 11, true)
  y -= 22
  for (const text of wrapText(address(data.seller), 78).slice(0, 2)) { draw(text, margin, 8, false, muted); y -= 11 }
  if (data.seller.gstin) draw(`GSTIN: ${data.seller.gstin}`, margin, 8, true, muted)
  y -= 24
  line()
  y -= 22
  draw(`Invoice No: ${data.invoice.invoiceNumber}`, margin, 9, true)
  draw(`Date: ${indianDate(data.invoice.invoiceDate)}`, 360, 9)
  y -= 16
  draw(`Place of supply: ${data.invoice.placeOfSupply ? `${stateName(data.invoice.placeOfSupply)} (${data.invoice.placeOfSupply})` : "—"}`, margin, 9)
  draw(`Reverse charge: ${data.invoice.reverseCharge ? "Yes" : "No"}`, 360, 9)
  y -= 28
  draw("BILL TO", margin, 8, true, muted)
  y -= 15
  draw(data.buyer.tradeName || data.buyer.legalName || "Customer", margin, 11, true)
  y -= 14
  for (const text of wrapText(address(data.buyer), 78).slice(0, 3)) { draw(text, margin, 8, false, muted); y -= 11 }
  if (data.buyer.gstin) { draw(`GSTIN: ${data.buyer.gstin}`, margin, 8, false, muted); y -= 11 }
  y -= 14
  line()
  y -= 20
  draw("Description", margin, 8, true, muted)
  draw("HSN/SAC", 292, 8, true, muted)
  draw("Qty", 360, 8, true, muted)
  draw("Rate", 406, 8, true, muted)
  draw("Amount", 493, 8, true, muted)
  y -= 12
  line()
  y -= 18

  totals.lines.forEach((item, index) => {
    if (y < 165) {
      nextPage()
      draw("Invoice items (continued)", margin, 12, true)
      y -= 24
    }
    const descriptionLines = wrapText(item.description || `Item ${index + 1}`, 38).slice(0, 2)
    draw(descriptionLines[0], margin, 9)
    draw(item.hsn || "—", 292, 9)
    draw(String(item.quantity), 360, 9)
    draw(item.rate.toFixed(2), 406, 9)
    draw(item.total.toFixed(2), 493, 9, true)
    if (descriptionLines[1]) { y -= 12; draw(descriptionLines[1], margin, 8, false, muted) }
    y -= 11
    draw(`Taxable ${item.taxable.toFixed(2)} · GST ${item.gstRate}%`, margin, 7, false, muted)
    y -= 20
  })

  if (y < 245) nextPage()
  line()
  y -= 22
  const summaryRow = (label: string, value: number, strong = false) => {
    draw(label, 355, strong ? 10 : 9, strong, strong ? ink : muted)
    draw(value.toFixed(2), 493, strong ? 10 : 9, strong)
    y -= 18
  }
  summaryRow("Taxable value", totals.taxable)
  if (totals.cgst) summaryRow("CGST", totals.cgst)
  if (totals.sgst) summaryRow("SGST", totals.sgst)
  if (totals.utgst) summaryRow("UTGST", totals.utgst)
  if (totals.igst) summaryRow("IGST", totals.igst)
  if (totals.cess) summaryRow("Cess", totals.cess)
  if (totals.otherCharges) summaryRow(data.other.otherLabel.trim() || "Other charges", totals.otherCharges)
  if (totals.roundOff) summaryRow("Round off", totals.roundOff)
  line(6)
  summaryRow("Grand total (Rs.)", totals.grandTotal, true)
  y -= 5
  for (const text of wrapText(amountInWords(totals.grandTotal), 85)) { draw(text, margin, 8, true); y -= 11 }
  y -= 15
  if (data.invoice.notes) {
    draw("Notes", margin, 8, true, muted); y -= 13
    for (const text of wrapText(data.invoice.notes, 95).slice(0, 3)) { draw(text, margin, 8); y -= 11 }
    y -= 8
  }
  if (data.invoice.terms) {
    draw("Terms & Conditions", margin, 8, true, muted); y -= 13
    for (const text of data.invoice.terms.split("\n").flatMap((text) => wrapText(text, 100)).slice(0, 8)) { draw(text, margin, 7, false, muted); y -= 10 }
  }
  if (data.invoice.showSignature) {
    draw(data.invoice.signatureLabel || "Authorized Signatory", 405, 8, true, muted)
  }
  return document.save()
}

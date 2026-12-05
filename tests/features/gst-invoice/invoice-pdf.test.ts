import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { buildInvoicePdf, indianDate } from "../../../features/gst-invoice/lib/invoice-pdf.ts"
import { calculateGstInvoice, createDefaultGstInvoice, createGstLineItem, missingInvoiceDetails, type GstInvoiceData } from "../../../features/gst-invoice/model/gst-invoice.ts"
import { pageOperators } from "../../document-runtime/fixtures.ts"

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

async function pdfText(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes)
  return { pages: document.getPageCount(), operators: document.getPages().map(pageOperators).join("\n") }
}

function invoice(buyer: string, quantity: number): GstInvoiceData {
  const data = createDefaultGstInvoice()
  data.seller.tradeName = "Hell Yeah Traders"
  data.buyer.legalName = buyer
  data.invoice.invoiceNumber = "INV/26-27/0042"
  data.items = [{ ...createGstLineItem("item-1"), description: "Printer paper", quantity, rate: 250, gstRate: 18 }]
  return data
}

test("the invoice PDF prints the totals calculated from the same snapshot", async () => {
  const data = invoice("Acme One", 3)
  const totals = calculateGstInvoice(data)
  const { operators } = await pdfText(await buildInvoicePdf(data))
  for (const text of ["INV/26-27/0042", "Acme One", "Printer paper", totals.taxable.toFixed(2), totals.grandTotal.toFixed(2)]) {
    assert.ok(operators.includes(hex(text)), `missing ${text}`)
  }
})

test("edit, download, edit, download gives the new values the second time", async () => {
  const first = invoice("Acme One", 3)
  const firstPdf = await pdfText(await buildInvoicePdf(structuredClone(first)))

  const second = structuredClone(first)
  second.buyer.legalName = "Bharat Two"
  second.items[0].quantity = 5
  const secondPdf = await pdfText(await buildInvoicePdf(structuredClone(second)))

  const firstTotal = calculateGstInvoice(first).grandTotal.toFixed(2)
  const secondTotal = calculateGstInvoice(second).grandTotal.toFixed(2)
  assert.notEqual(firstTotal, secondTotal)
  assert.ok(firstPdf.operators.includes(hex("Acme One")) && firstPdf.operators.includes(hex(firstTotal)))
  assert.ok(secondPdf.operators.includes(hex("Bharat Two")) && secondPdf.operators.includes(hex(secondTotal)))
  assert.ok(!secondPdf.operators.includes(hex("Acme One")))
})

test("long invoices continue onto more pages without dropping items", async () => {
  const data = invoice("Acme One", 1)
  data.items = Array.from({ length: 40 }, (_, index) => ({ ...createGstLineItem(`item-${index}`), description: `Line ${index + 1}`, rate: 10 + index }))
  const { pages, operators } = await pdfText(await buildInvoicePdf(data))
  assert.ok(pages > 1)
  for (const index of [1, 20, 40]) assert.ok(operators.includes(hex(`Line ${index}`)), `missing line ${index}`)
  assert.ok(operators.includes(hex(calculateGstInvoice(data).grandTotal.toFixed(2))))
})

test("non-Latin text is printed safely instead of crashing the writer", async () => {
  const data = invoice("राम ट्रेडर्स ₹", 1)
  const { operators } = await pdfText(await buildInvoicePdf(data))
  assert.ok(operators.includes(hex("Rs.")))
})

test("invoice dates print day first, the way Indian invoices show them", async () => {
  assert.equal(indianDate("2026-12-02"), "02/12/2026")
  assert.equal(indianDate(""), "—")
  const data = invoice("Date Check Ltd", 1)
  data.invoice.invoiceDate = "2026-04-09"
  const { operators } = await pdfText(await buildInvoicePdf(data))
  assert.ok(operators.includes(hex("Date: 09/04/2026")), "the PDF shows 09/04/2026")
})

test("a blank invoice lists every missing detail, and the business name is never printed as TAX INVOICE", async () => {
  const blank = createDefaultGstInvoice()
  assert.deepEqual(missingInvoiceDetails(blank).map((item) => item.field), ["Business name", "Seller GSTIN", "Business address line 1", "Place of supply", "Item 1 description"])
  const filled = invoice("Acme One", 1)
  filled.seller.gstin = "27AAPFU0939F1ZV"
  filled.seller.address1 = "12 MG Road"
  filled.invoice.placeOfSupply = "27"
  assert.deepEqual(missingInvoiceDetails(filled), [])
  filled.seller.gstin = "27AAPFU"
  assert.deepEqual(missingInvoiceDetails(filled).map((item) => item.label), ["a valid GSTIN"])

  const { operators } = await pdfText(await buildInvoicePdf(blank))
  // "TAX INVOICE" appears once, as the invoice type on the right.
  assert.equal(operators.split(hex("TAX INVOICE")).length - 1, 1)
})

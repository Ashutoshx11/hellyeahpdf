import assert from "node:assert/strict"
import { test } from "node:test"

import { amountInWords, calculateGstInvoice, createDefaultGstInvoice, createGstLineItem, type GstInvoiceData } from "../../../features/gst-invoice/model/gst-invoice.ts"

function invoice(sellerState: string, placeOfSupply: string, items: Array<Partial<ReturnType<typeof createGstLineItem>>>): GstInvoiceData {
  const data = createDefaultGstInvoice()
  data.seller.stateCode = sellerState
  data.invoice.placeOfSupply = placeOfSupply
  data.items = items.map((item, index) => ({ ...createGstLineItem(`item-${index}`), ...item }))
  return data
}

test("intra-state supply splits GST into equal CGST and SGST; inter-state is all IGST", () => {
  const local = calculateGstInvoice(invoice("27", "27", [{ quantity: 3, rate: 250, gstRate: 18 }]))
  assert.deepEqual([local.taxable, local.cgst, local.sgst, local.igst, local.grandTotal], [750, 67.5, 67.5, 0, 885])
  const interstate = calculateGstInvoice(invoice("27", "29", [{ quantity: 3, rate: 250, gstRate: 18 }]))
  assert.deepEqual([interstate.cgst, interstate.sgst, interstate.igst, interstate.isInterstate], [0, 0, 135, true])
})

test("UTGST only in union territories without a legislature; Delhi and Puducherry charge SGST", () => {
  for (const code of ["04", "26", "31", "35", "38"]) {
    const totals = calculateGstInvoice(invoice(code, code, [{ rate: 100, gstRate: 18 }]))
    assert.deepEqual([totals.cgst, totals.utgst, totals.sgst], [9, 9, 0], `state ${code}`)
  }
  for (const code of ["07", "34", "01"]) {
    const totals = calculateGstInvoice(invoice(code, code, [{ rate: 100, gstRate: 18 }]))
    assert.deepEqual([totals.cgst, totals.sgst, totals.utgst], [9, 9, 0], `state ${code}`)
  }
})

test("every amount is whole paise and the printed rows add up exactly; an odd paisa goes to SGST", () => {
  // 0.33 × 3 at 5%: tax 0.0495 → 0.05, which can't split evenly.
  const totals = calculateGstInvoice({ ...invoice("27", "27", [{ quantity: 3, rate: 0.33, gstRate: 5 }]), invoice: { ...createDefaultGstInvoice().invoice, placeOfSupply: "27", roundOff: false } })
  assert.deepEqual([totals.taxable, totals.cgst, totals.sgst, totals.grandTotal], [0.99, 0.02, 0.03, 1.04])
  const many = calculateGstInvoice(invoice("27", "27", Array.from({ length: 7 }, () => ({ quantity: 1, rate: 10.1, gstRate: 18 }))))
  for (const value of [many.taxable, many.cgst, many.sgst, many.beforeRound, many.grandTotal]) assert.equal(Math.round(value * 100) / 100, value)
  assert.equal(Math.round((many.taxable + many.cgst + many.sgst + many.roundOff) * 100), Math.round(many.grandTotal * 100))
  assert.equal(many.grandTotal, Math.round(many.grandTotal), "round-off gives a whole rupee")
})

test("discounts, cess and shipping tax are applied; other charges are added but not taxed", () => {
  const data = invoice("27", "27", [{ quantity: 2, rate: 1000, discount: 10, discountType: "percent", gstRate: 28, cessRate: 12 }])
  data.other = { shipping: 100, shippingGstRate: 18, other: 50, otherLabel: "Reimbursed courier" }
  data.invoice.roundOff = false
  const totals = calculateGstInvoice(data)
  // Items 1800 + shipping 100 taxable; GST 504 + 18; cess 216; other 50.
  assert.deepEqual([totals.taxable, totals.cgst + totals.sgst, totals.cess, totals.otherCharges, totals.grandTotal], [1900, 522, 216, 50, 2688])
})

test("a Bill of Supply charges no GST, and an export invoice is IGST whatever state is picked", () => {
  const bill = invoice("27", "27", [{ rate: 1000, gstRate: 18 }])
  bill.invoice.invoiceType = "Bill of Supply"
  const billTotals = calculateGstInvoice(bill)
  assert.deepEqual([billTotals.cgst, billTotals.sgst, billTotals.igst, billTotals.grandTotal], [0, 0, 0, 1000])
  const exported = invoice("27", "27", [{ rate: 1000, gstRate: 18 }])
  exported.invoice.invoiceType = "Export Invoice"
  const exportTotals = calculateGstInvoice(exported)
  assert.deepEqual([exportTotals.cgst, exportTotals.igst, exportTotals.isInterstate], [0, 180, true])
})

test("amounts in words use Indian grouping, paise and crores above 99", () => {
  assert.equal(amountInWords(885), "Eight Hundred Eighty Five Rupees Only")
  assert.equal(amountInWords(1_23_45_678), "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees Only")
  assert.equal(amountInWords(1250.5), "One Thousand Two Hundred Fifty Rupees and Fifty Paise Only")
  assert.equal(amountInWords(0.07), "Seven Paise Only")
  assert.equal(amountInWords(1500_00_00_000), "One Thousand Five Hundred Crore Rupees Only")
  assert.equal(amountInWords(0), "Zero Rupees Only")
})

test("CGST and SGST split whole paise, even where floating point would round 0.58 down to 57.99 paise", () => {
  for (let paise = 1; paise <= 5000; paise++) {
    const totals = calculateGstInvoice(invoice("27", "27", [{ quantity: 1, rate: paise / 100, gstRate: 100 }]))
    const [cgst, sgst] = [Math.round(totals.cgst * 100), Math.round(totals.sgst * 100)]
    assert.equal(cgst + sgst, paise)
    assert.ok(sgst - cgst === paise % 2, `${paise} paise split as ${cgst} + ${sgst}`)
  }
})

test("one rupee and one paisa are singular in words", () => {
  assert.equal(amountInWords(1), "One Rupee Only")
  assert.equal(amountInWords(1.01), "One Rupee and One Paisa Only")
  assert.equal(amountInWords(2.01), "Two Rupees and One Paisa Only")
})

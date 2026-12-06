import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { buildReceiptPdf } from "../../../features/pos-billing/lib/receipt-pdf.ts"
import { DEFAULT_POS_PRODUCTS, DEFAULT_POS_SHOP, calculatePosBill, createPosDraft, createPosReceipt, type PosReceipt } from "../../../features/pos-billing/model/pos-billing.ts"
import { pageOperators } from "../../document-runtime/fixtures.ts"

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

async function receiptText(receipt: PosReceipt) {
  const document = await PDFDocument.load(await buildReceiptPdf(receipt))
  return document.getPages().map(pageOperators).join("\n")
}

function finalizedReceipt(): PosReceipt {
  const draft = { ...createPosDraft(), customerName: "Asha", cart: [{ productId: "cotton-tee", quantity: 2, discount: 0 }, { productId: "notebook-a5", quantity: 3, discount: 0 }] }
  return createPosReceipt("BILL-0001", "2026-10-31T10:00:00.000Z", DEFAULT_POS_SHOP, DEFAULT_POS_PRODUCTS, draft)
}

test("the receipt PDF prints the totals of its finalized sale", async () => {
  const receipt = finalizedReceipt()
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  const text = await receiptText(receipt)
  for (const value of ["BILL-0001", "Cotton T-Shirt", "Notebook A5", "Asha", totals.total.toFixed(2), "Paid via Cash"]) {
    assert.ok(text.includes(hex(value)), `missing ${value}`)
  }
})

test("price and name edits made on the receipt itself are what gets printed", async () => {
  const receipt = finalizedReceipt()
  receipt.draft.cart[0] = { ...receipt.draft.cart[0], nameOverride: "Festival Tee", unitPrice: 450 }
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  const text = await receiptText(receipt)
  assert.ok(text.includes(hex("Festival Tee")))
  assert.ok(!text.includes(hex("Cotton T-Shirt")))
  assert.ok(text.includes(hex(totals.total.toFixed(2))))
})

test("a receipt with more items grows the page instead of running off it", async () => {
  const receipt = finalizedReceipt()
  receipt.draft.cart = receipt.products.map((product) => ({ productId: product.id, quantity: 1, discount: 0 }))
  const document = await PDFDocument.load(await buildReceiptPdf(receipt))
  assert.equal(document.getPageCount(), 1)
  assert.ok(document.getPage(0).getHeight() >= 330 + receipt.products.length * 38)
})

test("editing the live shop, catalogue and cart after a sale leaves the old receipt PDF unchanged", async () => {
  const shop = { ...DEFAULT_POS_SHOP }
  const products = DEFAULT_POS_PRODUCTS.map((product) => ({ ...product }))
  const draft = { ...createPosDraft(), cart: [{ productId: "cotton-tee", quantity: 2, discount: 0 }] }
  const receipt = createPosReceipt("BILL-0002", "2026-10-31T10:00:00.000Z", shop, products, draft)
  const before = await receiptText(receipt)

  shop.name = "Renamed Shop"
  products[0].name = "Renamed Tee"
  products[0].price = 999
  draft.cart[0].quantity = 7

  assert.equal(await receiptText(receipt), before)
  assert.ok(before.includes(hex("Cotton T-Shirt")) && !before.includes(hex("Renamed Tee")))
})

test("POS totals are whole paise, taxable + CGST + SGST is the total, and inclusive prices aren't changed by tax", () => {
  const draft = { ...createPosDraft(), billDiscount: 7, cart: [{ productId: "cotton-tee", quantity: 3, discount: 5 }, { productId: "steel-bottle", quantity: 1, discount: 0 }] }
  const inclusive = calculatePosBill(draft, DEFAULT_POS_PRODUCTS, true)
  for (const value of [inclusive.taxable, inclusive.tax, inclusive.cgst, inclusive.sgst, inclusive.total, ...inclusive.lines.map((line) => line.tax)]) assert.equal(Math.round(value * 100) / 100, value)
  assert.equal(Math.round((inclusive.taxable + inclusive.cgst + inclusive.sgst) * 100), Math.round(inclusive.total * 100))
  assert.ok(inclusive.sgst - inclusive.cgst >= 0 && inclusive.sgst - inclusive.cgst <= 0.011)
  // 3 × 499 less 5% then 7% = 1322.60; 349 less 7% = 324.57; GST inside those prices.
  assert.equal(inclusive.total, 1647.17)
  const exclusive = calculatePosBill({ ...createPosDraft(), cart: [{ productId: "steel-bottle", quantity: 1, discount: 0 }] }, DEFAULT_POS_PRODUCTS, false)
  assert.deepEqual([exclusive.taxable, exclusive.cgst, exclusive.sgst, exclusive.total], [349, 31.41, 31.41, 411.82])
})

test("the receipt shows the discount before the rows that add up, and CGST/SGST separately", async () => {
  const receipt = finalizedReceipt()
  receipt.draft.billDiscount = 10
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  const text = await receiptText(receipt)
  for (const value of ["CGST", "SGST", totals.cgst.toFixed(2), totals.sgst.toFixed(2), totals.taxable.toFixed(2)]) assert.ok(text.includes(hex(value)), `missing ${value}`)
  assert.ok(text.indexOf(hex("Discount")) < text.indexOf(hex("Taxable")))
})

test("the printed discount is exactly the list price minus what's charged, to the paisa", () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const paise = (value: number) => Math.round(value * 100)
  for (let bill = 0; bill < 500; bill++) {
    const products = Array.from({ length: 4 }, (_, index) => ({ ...DEFAULT_POS_PRODUCTS[0], id: `p${index}`, price: Math.round(random() * 100_000) / 100, gstRate: [0, 5, 12, 18, 28][Math.floor(random() * 5)] }))
    const cart = products.map((product) => ({ productId: product.id, quantity: 1 + Math.floor(random() * 5), discount: Math.floor(random() * 30) }))
    const draft = { ...createPosDraft(), billDiscount: Math.floor(random() * 20), cart }
    const included = calculatePosBill(draft, products, true)
    assert.equal(paise(included.listValue) - paise(included.discount), paise(included.total), `bill ${bill}, prices include GST`)
    const excluded = calculatePosBill(draft, products, false)
    assert.equal(paise(excluded.listValue) - paise(excluded.discount), paise(excluded.taxable), `bill ${bill}, GST added`)
  }
})

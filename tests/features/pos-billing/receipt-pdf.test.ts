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

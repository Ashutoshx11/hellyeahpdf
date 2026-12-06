export type PosPaymentMethod = "Cash" | "UPI" | "Card" | "Split"

export type PosProduct = {
  id: string
  name: string
  price: number
  gstRate: number
  category: string
  hsn: string
  barcode: string
  stock: number | null
}

export type PosCartLine = {
  productId: string
  quantity: number
  discount: number
  nameOverride?: string
  unitPrice?: number
  gstRateOverride?: number
  hsnOverride?: string
}

export type PosShop = {
  name: string
  tagline: string
  address: string
  phone: string
  gstin: string
  footer: string
  pricesIncludeGst: boolean
}

export type PosDraft = {
  customerName: string
  customerPhone: string
  orderReference: string
  paymentMethod: PosPaymentMethod
  billDiscount: number
  amountReceived: number
  splitCash: number
  splitDigital: number
  cart: PosCartLine[]
}

export type PosReceipt = {
  id: string
  createdAt: string
  shop: PosShop
  products: PosProduct[]
  draft: PosDraft
}

export type PosCalculatedLine = {
  product: PosProduct
  quantity: number
  discount: number
  listValue: number
  discountValue: number
  taxable: number
  tax: number
  total: number
}

export type PosTotals = {
  lines: PosCalculatedLine[]
  listValue: number
  discount: number
  taxable: number
  tax: number
  /** The GST split for a counter sale, which is always intra-state: half CGST, the rest (any odd paisa) SGST. */
  cgst: number
  sgst: number
  total: number
  itemCount: number
}

export const DEFAULT_POS_PRODUCTS: PosProduct[] = [
  { id: "cotton-tee", name: "Cotton T-Shirt", price: 499, gstRate: 12, category: "Clothing", hsn: "6109", barcode: "890100000001", stock: 24 },
  { id: "denim-jeans", name: "Denim Jeans", price: 1299, gstRate: 12, category: "Clothing", hsn: "6203", barcode: "890100000002", stock: 16 },
  { id: "casual-sneakers", name: "Casual Sneakers", price: 1899, gstRate: 18, category: "Footwear", hsn: "6404", barcode: "890100000003", stock: 11 },
  { id: "leather-belt", name: "Leather Belt", price: 399, gstRate: 12, category: "Accessories", hsn: "4203", barcode: "890100000004", stock: 30 },
  { id: "steel-bottle", name: "Stainless Steel Bottle", price: 349, gstRate: 18, category: "Home", hsn: "7323", barcode: "890100000005", stock: 18 },
  { id: "notebook-a5", name: "Notebook A5", price: 89, gstRate: 12, category: "Stationery", hsn: "4820", barcode: "890100000006", stock: 42 },
  { id: "ballpoint-pack", name: "Ballpoint Pen · Pack of 10", price: 60, gstRate: 12, category: "Stationery", hsn: "9608", barcode: "890100000007", stock: 55 },
  { id: "sanitizer", name: "Hand Sanitizer · 500ml", price: 199, gstRate: 18, category: "Health", hsn: "3808", barcode: "890100000008", stock: 14 },
  { id: "sunglasses", name: "Sunglasses", price: 799, gstRate: 18, category: "Accessories", hsn: "9004", barcode: "890100000009", stock: 9 },
  { id: "backpack", name: "Backpack · 20L", price: 1199, gstRate: 18, category: "Bags", hsn: "4202", barcode: "890100000010", stock: 13 },
]

export const DEFAULT_POS_SHOP: PosShop = {
  name: "My Shop",
  tagline: "Quality you can trust",
  address: "123 Main Street, City — 400001",
  phone: "+91 98765 43210",
  gstin: "",
  footer: "Thank you! Come again.",
  pricesIncludeGst: true,
}

export function createPosDraft(): PosDraft {
  return {
    customerName: "",
    customerPhone: "",
    orderReference: "",
    paymentMethod: "Cash",
    billDiscount: 0,
    amountReceived: 0,
    splitCash: 0,
    splitDigital: 0,
    cart: [],
  }
}

/** Freezes a completed sale: the receipt keeps its own copies, so later shop, catalogue or cart edits never rewrite it. */
export function createPosReceipt(id: string, createdAt: string, shop: PosShop, products: PosProduct[], draft: PosDraft): PosReceipt {
  return {
    id,
    createdAt,
    shop: { ...shop },
    products: products.map((product) => ({ ...product })),
    draft: { ...draft, cart: draft.cart.map((line) => ({ ...line })) },
  }
}

const paise = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

export function calculatePosBill(draft: PosDraft, products: PosProduct[], pricesIncludeGst: boolean): PosTotals {
  const productMap = new Map(products.map((product) => [product.id, product]))
  const billFactor = Math.max(0, Math.min(100, draft.billDiscount)) / 100
  const lines = draft.cart.flatMap<PosCalculatedLine>((cartLine) => {
    const product = productMap.get(cartLine.productId)
    if (!product) return []
    const effectiveProduct = {
      ...product,
      name: cartLine.nameOverride ?? product.name,
      price: cartLine.unitPrice ?? product.price,
      gstRate: cartLine.gstRateOverride ?? product.gstRate,
      hsn: cartLine.hsnOverride ?? product.hsn,
    }
    const quantity = Math.max(1, cartLine.quantity || 1)
    const listValue = Math.max(0, effectiveProduct.price) * quantity
    const itemFactor = Math.max(0, Math.min(100, cartLine.discount)) / 100
    const combinedDiscount = 1 - (1 - itemFactor) * (1 - billFactor)
    const discountedValue = listValue * (1 - combinedDiscount)
    const taxRate = Math.max(0, effectiveProduct.gstRate) / 100
    // Every printed amount is whole paise, and taxable + GST is exactly the line total.
    const total = pricesIncludeGst ? paise(discountedValue) : paise(paise(discountedValue) * (1 + taxRate))
    const taxable = pricesIncludeGst ? paise(discountedValue / (1 + taxRate)) : paise(discountedValue)
    const tax = paise(total - taxable)
    return [{
      product: effectiveProduct,
      quantity,
      discount: cartLine.discount,
      listValue: paise(listValue),
      // Whole paise of each, so the printed discount is exactly list price minus what's charged.
      discountValue: paise(paise(listValue) - paise(discountedValue)),
      taxable,
      tax,
      total,
    }]
  })

  const sum = (pick: (line: PosCalculatedLine) => number) => paise(lines.reduce((total, line) => total + pick(line), 0))
  const tax = sum((line) => line.tax)
  const cgst = paise(Math.floor(Math.round(tax * 100) / 2) / 100)
  return {
    lines,
    listValue: sum((line) => line.listValue),
    discount: sum((line) => line.discountValue),
    taxable: sum((line) => line.taxable),
    tax,
    cgst,
    sgst: paise(tax - cgst),
    total: sum((line) => line.total),
    itemCount: lines.reduce((count, line) => count + line.quantity, 0),
  }
}

export function formatPosMoney(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)
}

export function createPosBillNumber(now = new Date()) {
  const stamp = [
    String(now.getFullYear()).slice(-2),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("")
  const time = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`
  return `B${stamp}${time}`
}

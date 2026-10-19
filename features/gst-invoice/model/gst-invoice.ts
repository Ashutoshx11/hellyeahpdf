export type DiscountType = "percent" | "flat"

export type GstParty = {
  tradeName: string
  legalName: string
  gstin: string
  pan: string
  address1: string
  address2: string
  city: string
  stateCode: string
  pin: string
  phone: string
  email: string
  website: string
}

export type GstSeller = GstParty & {
  logo: string
  bankName: string
  accountNumber: string
  ifsc: string
  upi: string
}

export type GstBuyer = GstParty & {
  poNumber: string
  poDate: string
}

export type GstInvoiceConfig = {
  invoiceType: "Tax Invoice" | "Bill of Supply" | "Export Invoice"
  supplyType: "B2B" | "B2C"
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  placeOfSupply: string
  reverseCharge: boolean
  signatureLabel: string
  showSignature: boolean
  roundOff: boolean
  notes: string
  terms: string
}

export type GstLineItem = {
  id: string
  description: string
  hsn: string
  unit: string
  quantity: number
  rate: number
  discount: number
  discountType: DiscountType
  gstRate: number
  cessRate: number
  isService: boolean
}

export type GstOtherCharges = {
  shipping: number
  shippingGstRate: number
  other: number
  otherLabel: string
}

export type GstInvoiceData = {
  seller: GstSeller
  buyer: GstBuyer
  invoice: GstInvoiceConfig
  items: GstLineItem[]
  other: GstOtherCharges
}

export type GstLineTotal = GstLineItem & {
  taxable: number
  tax: number
  cess: number
  total: number
}

export type GstInvoiceTotals = {
  lines: GstLineTotal[]
  taxable: number
  cgst: number
  sgst: number
  utgst: number
  igst: number
  cess: number
  shippingTax: number
  otherCharges: number
  beforeRound: number
  roundOff: number
  grandTotal: number
  isInterstate: boolean
}

export const GST_STATES = [
  ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"],
  ["04", "Chandigarh"], ["05", "Uttarakhand"], ["06", "Haryana"], ["07", "Delhi"],
  ["08", "Rajasthan"], ["09", "Uttar Pradesh"], ["10", "Bihar"], ["11", "Sikkim"],
  ["12", "Arunachal Pradesh"], ["13", "Nagaland"], ["14", "Manipur"], ["15", "Mizoram"],
  ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"], ["19", "West Bengal"],
  ["20", "Jharkhand"], ["21", "Odisha"], ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"],
  ["24", "Gujarat"], ["26", "Dadra and Nagar Haveli and Daman and Diu"],
  ["27", "Maharashtra"], ["29", "Karnataka"], ["30", "Goa"], ["31", "Lakshadweep"],
  ["32", "Kerala"], ["33", "Tamil Nadu"], ["34", "Puducherry"],
  ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"], ["37", "Andhra Pradesh"],
  ["38", "Ladakh"], ["97", "Other Territory"], ["99", "Centre Jurisdiction"],
] as const

const unionTerritories = new Set(["04", "07", "26", "31", "34", "35", "38"])

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

function financialYear(date: Date) {
  const year = date.getFullYear()
  const start = date.getMonth() < 3 ? year - 1 : year
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`
}

export function generateInvoiceNumber(currentValue: string, invoiceDate = "") {
  const requestedDate = invoiceDate ? new Date(`${invoiceDate}T00:00:00`) : new Date()
  const date = Number.isNaN(requestedDate.getTime()) ? new Date() : requestedDate
  const prefix = `INV/${financialYear(date)}/`
  const currentMatch = currentValue.startsWith(prefix) ? currentValue.match(/(\d+)$/) : null
  const currentSequence = currentMatch ? Number(currentMatch[1]) : 0
  const nextSequence = Number.isSafeInteger(currentSequence) && currentSequence < 999999 ? currentSequence + 1 : 1
  return `${prefix}${String(nextSequence).padStart(4, "0")}`
}

export function createDefaultGstInvoice(): GstInvoiceData {
  const now = new Date()
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const party: GstParty = {
    tradeName: "", legalName: "", gstin: "", pan: "", address1: "", address2: "",
    city: "", stateCode: "", pin: "", phone: "", email: "", website: "",
  }

  return {
    seller: {
      ...party, logo: "", bankName: "", accountNumber: "", ifsc: "", upi: "",
    },
    buyer: {
      ...party, poNumber: "", poDate: "",
    },
    invoice: {
      invoiceType: "Tax Invoice",
      supplyType: "B2B",
      invoiceNumber: `INV/${financialYear(now)}/0001`,
      invoiceDate: localDate,
      dueDate: "",
      placeOfSupply: "",
      reverseCharge: false,
      signatureLabel: "Authorized Signatory",
      showSignature: true,
      roundOff: true,
      notes: "Thank you for your business!",
      terms: "1. Payment is due within 30 days of invoice date.\n2. Goods once sold will not be taken back.\n3. Interest @ 18% p.a. will be charged on overdue payments.\n4. Subject to jurisdiction of local courts.",
    },
    items: [createGstLineItem("item-1")],
    other: { shipping: 0, shippingGstRate: 0, other: 0, otherLabel: "" },
  }
}

export function createGstLineItem(id = globalThis.crypto?.randomUUID?.() ?? `item-${Date.now()}`): GstLineItem {
  return {
    id, description: "", hsn: "", unit: "NOS", quantity: 1, rate: 0,
    discount: 0, discountType: "percent", gstRate: 18, cessRate: 0, isService: false,
  }
}

export function derivePan(gstin: string) {
  const normalized = gstin.toUpperCase().replace(/\s/g, "")
  return normalized.length >= 12 ? normalized.slice(2, 12) : ""
}

export function calculateGstInvoice(data: GstInvoiceData): GstInvoiceTotals {
  const lines = data.items.map((item) => {
    const base = Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0)
    const discount = item.discountType === "percent"
      ? base * Math.min(100, Math.max(0, Number(item.discount) || 0)) / 100
      : Math.min(base, Math.max(0, Number(item.discount) || 0))
    const taxable = Math.max(0, base - discount)
    const tax = taxable * Math.max(0, Number(item.gstRate) || 0) / 100
    const cess = taxable * Math.max(0, Number(item.cessRate) || 0) / 100
    return { ...item, taxable, tax, cess, total: taxable + tax + cess }
  })

  const lineTaxable = lines.reduce((sum, line) => sum + line.taxable, 0)
  const lineTax = lines.reduce((sum, line) => sum + line.tax, 0)
  const cess = lines.reduce((sum, line) => sum + line.cess, 0)
  const shipping = Math.max(0, Number(data.other.shipping) || 0)
  const shippingTax = shipping * Math.max(0, Number(data.other.shippingGstRate) || 0) / 100
  const otherCharges = Math.max(0, Number(data.other.other) || 0)
  const taxable = lineTaxable + shipping + otherCharges
  const totalGst = lineTax + shippingTax
  const isInterstate = Boolean(data.seller.stateCode && data.invoice.placeOfSupply && data.seller.stateCode !== data.invoice.placeOfSupply)
  const cgst = isInterstate ? 0 : totalGst / 2
  const localTax = isInterstate ? 0 : totalGst / 2
  const utgst = !isInterstate && unionTerritories.has(data.invoice.placeOfSupply) ? localTax : 0
  const sgst = !isInterstate && !unionTerritories.has(data.invoice.placeOfSupply) ? localTax : 0
  const igst = isInterstate ? totalGst : 0
  const beforeRound = taxable + totalGst + cess
  const roundOff = data.invoice.roundOff ? Math.round(beforeRound) - beforeRound : 0

  return {
    lines, taxable, cgst, sgst, utgst, igst, cess, shippingTax, otherCharges,
    beforeRound, roundOff, grandTotal: beforeRound + roundOff, isInterstate,
  }
}

export function getComplianceChecks(data: GstInvoiceData) {
  return [
    { label: "Invoice type", complete: Boolean(data.invoice.invoiceType) },
    { label: "Invoice number", complete: Boolean(data.invoice.invoiceNumber.trim()) },
    { label: "Invoice date", complete: Boolean(data.invoice.invoiceDate) },
    { label: "Supplier GSTIN", complete: GSTIN_PATTERN.test(data.seller.gstin) },
    { label: "Supplier state", complete: Boolean(data.seller.stateCode) },
    { label: "Buyer name", complete: Boolean(data.buyer.tradeName.trim()) },
    { label: "Place of supply", complete: Boolean(data.invoice.placeOfSupply) },
    { label: "HSN/SAC on all items", complete: data.items.length > 0 && data.items.every((item) => item.hsn.trim()) },
  ]
}

export const formatInr = (value: number, decimals = 2) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: decimals, maximumFractionDigits: decimals,
}).format(Number.isFinite(value) ? value : 0)

const smallNumbers = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

function belowThousand(value: number): string {
  if (value < 20) return smallNumbers[value]
  if (value < 100) return `${tens[Math.floor(value / 10)]}${value % 10 ? ` ${smallNumbers[value % 10]}` : ""}`
  return `${smallNumbers[Math.floor(value / 100)]} Hundred${value % 100 ? ` ${belowThousand(value % 100)}` : ""}`
}

export function amountInWords(value: number) {
  let amount = Math.max(0, Math.round(value))
  if (!amount) return "Zero Rupees Only"
  const groups: [number, string][] = [[10_000_000, "Crore"], [100_000, "Lakh"], [1_000, "Thousand"]]
  const words: string[] = []
  for (const [size, label] of groups) {
    if (amount >= size) {
      words.push(`${belowThousand(Math.floor(amount / size))} ${label}`)
      amount %= size
    }
  }
  if (amount) words.push(belowThousand(amount))
  return `${words.join(" ")} Rupees Only`
}

export function stateName(code: string) {
  return GST_STATES.find(([stateCode]) => stateCode === code)?.[1] ?? ""
}

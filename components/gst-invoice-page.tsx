"use client"

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import Image from "next/image"
import {
  PiArrowLeft,
  PiArrowCounterClockwise,
  PiArrowRight,
  PiArrowsOutSimple,
  PiCheckCircleFill,
  PiCircle,
  PiCopy,
  PiDownloadSimple,
  PiFloppyDisk,
  PiImage,
  PiPlus,
  PiPrinter,
  PiTrash,
  PiX,
} from "react-icons/pi"
import { toast } from "sonner"

import PixelSoftPillButton from "@/components/pixel-perfect/soft-pill-button"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import {
  GST_STATES,
  GSTIN_PATTERN,
  amountInWords,
  calculateGstInvoice,
  createDefaultGstInvoice,
  createGstLineItem,
  derivePan,
  formatInr,
  generateInvoiceNumber,
  getComplianceChecks,
  stateName,
  type GstBuyer,
  type GstInvoiceConfig,
  type GstInvoiceData,
  type GstInvoiceTotals,
  type GstLineItem,
  type GstOtherCharges,
  type GstSeller,
} from "@/lib/gst-invoice"

const DRAFT_KEY = "hell-yeah-pdf-gst-invoice-draft"
const TEMPLATE_KEY = "hell-yeah-pdf-gst-invoice-template"
type GuideStep = "Details" | "Items" | "Payment" | "Review"

type InvoicePaperEditor = {
  updateSeller: (patch: Partial<GstSeller>) => void
  updateBuyer: (patch: Partial<GstBuyer>) => void
  updateInvoice: (patch: Partial<GstInvoiceConfig>) => void
  updateItem: (id: string, patch: Partial<GstLineItem>) => void
}

const GUIDE_STEPS: ReadonlyArray<{ id: GuideStep; label: string; hint: string }> = [
  { id: "Details", label: "Details", hint: "Seller & customer" },
  { id: "Items", label: "Items", hint: "Products & tax" },
  { id: "Payment", label: "Payment", hint: "Totals & bank" },
  { id: "Review", label: "Review", hint: "Check & download" },
]

const inputClass = "gst-field h-11 w-full rounded-xl border border-border bg-background px-3 font-sans text-sm text-foreground shadow-sm outline-none transition-[border-color,box-shadow,background-color] duration-100 placeholder:text-muted-foreground/60 hover:border-foreground/25 focus:border-foreground/45 focus:ring-2 focus:ring-foreground/10 dark:border-white/12 dark:shadow-none dark:hover:border-white/20"
const textareaClass = `${inputClass} h-auto min-h-20 resize-y py-3`
const quietButton = "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border/70 bg-card px-4 text-sm font-medium text-foreground transition-[background-color,transform] duration-100 hover:bg-muted active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45"
const primaryButton = "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-foreground px-4 text-sm font-semibold text-background transition-[opacity,transform] duration-100 hover:opacity-88 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45"
const previewEditField = "w-full min-w-0 cursor-text rounded-[5px] border border-transparent bg-transparent px-1.5 py-1 font-sans text-sm text-zinc-900 outline-none transition-[border-color,box-shadow,background-color] duration-100 placeholder:text-zinc-400 hover:border-zinc-200 hover:bg-zinc-50/75 focus:border-zinc-400 focus:bg-white focus:shadow-[0_0_0_3px_rgba(161,161,170,0.18)]"
const previewSelectField = `${previewEditField} cursor-pointer`
const previewTableField = "w-full min-w-[3rem] cursor-text rounded border border-transparent bg-transparent px-1 py-1 font-sans text-[10px] text-zinc-900 outline-none transition-[border-color,box-shadow,background-color] duration-100 placeholder:text-zinc-400 hover:border-zinc-200 hover:bg-zinc-50 focus:border-zinc-400 focus:bg-white focus:shadow-[0_0_0_2px_rgba(161,161,170,0.2)]"
const previewGrowingField = "resize-none overflow-hidden [field-sizing:content]"

function Field({ label, hint, required, children, className = "" }: { label: string; hint?: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}{required ? " *" : ""}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[11px] leading-4 text-muted-foreground/65">{hint}</span> : null}
    </label>
  )
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <span className="shrink-0 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{children}</span>
      <span className="h-px flex-1 bg-border/60" />
    </div>
  )
}

function StateSelect({ value, onChange, placeholder = "Select state" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {GST_STATES.map(([code, name]) => <option value={code} key={code}>{code} — {name}</option>)}
    </select>
  )
}

function sanitizeFileName(value: string) {
  return value.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "invoice"
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.hidden = true
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function pdfSafe(value: string) {
  return value.replace(/[^\x20-\x7E]/g, (character) => character === "₹" ? "Rs." : " ")
}

function wrapText(value: string, max = 72) {
  const words = pdfSafe(value).split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    if (`${line} ${word}`.trim().length > max && line) {
      lines.push(line)
      line = word
    } else line = `${line} ${word}`.trim()
  }
  if (line) lines.push(line)
  return lines.length ? lines : [""]
}

async function buildInvoicePdf(data: GstInvoiceData, totals: GstInvoiceTotals) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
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

  draw(data.seller.tradeName || data.seller.legalName || "TAX INVOICE", margin, 20, true)
  draw(data.invoice.invoiceType.toUpperCase(), 430, 11, true)
  y -= 22
  for (const text of wrapText(address(data.seller), 78).slice(0, 2)) { draw(text, margin, 8, false, muted); y -= 11 }
  if (data.seller.gstin) draw(`GSTIN: ${data.seller.gstin}`, margin, 8, true, muted)
  y -= 24
  line()
  y -= 22
  draw(`Invoice No: ${data.invoice.invoiceNumber}`, margin, 9, true)
  draw(`Date: ${data.invoice.invoiceDate || "—"}`, 360, 9)
  y -= 16
  draw(`Place of supply: ${stateName(data.invoice.placeOfSupply) || "—"}`, margin, 9)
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

function InvoicePaper({ data, totals, compact = false, editor }: { data: GstInvoiceData; totals: GstInvoiceTotals; compact?: boolean; editor: InvoicePaperEditor }) {
  return (
    <article className={`mx-auto w-full bg-white font-sans text-zinc-900 ring-1 ring-black/[0.035] shadow-[0_2px_8px_rgba(0,0,0,0.08),0_24px_60px_-28px_rgba(0,0,0,0.32)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.58),0_28px_70px_-28px_rgba(0,0,0,0.9)] ${compact ? "min-h-[842px] max-w-[595px] p-8" : "min-h-[1120px] max-w-[920px] p-7 md:p-12"}`}>
          <header className="flex items-start justify-between gap-8 border-b border-zinc-200 pb-8">
            <div className="flex min-w-0 flex-1 gap-4">
              {data.seller.logo ? <Image src={data.seller.logo} alt="Seller logo" width={64} height={64} unoptimized className="size-16 rounded-xl object-contain" /> : null}
              <div className="min-w-0 flex-1">
                <textarea rows={1} aria-label="Business name" title="Click to edit business name" className={`${previewEditField} ${previewGrowingField} text-xl font-bold leading-tight md:text-2xl`} value={data.seller.tradeName} onChange={(event) => editor.updateSeller({ tradeName: event.target.value })} placeholder={data.seller.legalName || "Your business"} />
                <div className="mt-1 max-w-md text-zinc-500">
                  <textarea rows={1} aria-label="Business address line 1" title="Click to edit address" className={`${previewEditField} ${previewGrowingField} text-xs leading-5 text-zinc-600`} value={data.seller.address1} onChange={(event) => editor.updateSeller({ address1: event.target.value })} placeholder="Business address" />
                  <textarea rows={1} aria-label="Business address line 2" title="Click to edit address" className={`${previewEditField} ${previewGrowingField} text-xs leading-5 text-zinc-600`} value={data.seller.address2} onChange={(event) => editor.updateSeller({ address2: event.target.value })} placeholder="Area / locality" />
                  <div className="grid grid-cols-[1fr_1.35fr_0.7fr] gap-1">
                    <input aria-label="Business city" title="Click to edit city" className={`${previewEditField} text-xs text-zinc-600`} value={data.seller.city} onChange={(event) => editor.updateSeller({ city: event.target.value })} placeholder="City" />
                    <select aria-label="Business state" title="Click to edit state" className={`${previewSelectField} text-xs text-zinc-600`} value={data.seller.stateCode} onChange={(event) => editor.updateSeller({ stateCode: event.target.value })}><option value="">State</option>{GST_STATES.map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select>
                    <input aria-label="Business PIN code" title="Click to edit PIN code" className={`${previewEditField} text-xs text-zinc-600`} inputMode="numeric" value={data.seller.pin} onChange={(event) => editor.updateSeller({ pin: event.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="PIN" />
                  </div>
                </div>
                <label className="mt-1 flex items-center gap-1 text-xs font-semibold"><span>GSTIN</span><input aria-label="Seller GSTIN" title="Click to edit seller GSTIN" className={`${previewEditField} py-0.5 text-xs font-semibold uppercase`} value={data.seller.gstin} onChange={(event) => { const gstin = event.target.value.toUpperCase().replace(/\s/g, "").slice(0, 15); editor.updateSeller({ gstin, pan: derivePan(gstin), ...(gstin.length >= 2 ? { stateCode: gstin.slice(0, 2) } : {}) }) }} placeholder="Add GSTIN" /></label>
              </div>
            </div>
            <div className="w-36 shrink-0 text-right md:w-48">
              <select aria-label="Invoice type" title="Click to change invoice type" className={`${previewSelectField} text-right text-xs font-bold uppercase`} value={data.invoice.invoiceType} onChange={(event) => editor.updateInvoice({ invoiceType: event.target.value as GstInvoiceConfig["invoiceType"] })}><option>Tax Invoice</option><option>Bill of Supply</option><option>Export Invoice</option></select>
              <input aria-label="Invoice number" title="Click to edit invoice number" className={`${previewEditField} mt-1 text-right text-lg font-bold`} maxLength={16} value={data.invoice.invoiceNumber} onChange={(event) => editor.updateInvoice({ invoiceNumber: event.target.value })} />
              <input aria-label="Invoice date" title="Click to edit invoice date" className={`${previewEditField} mt-1 text-right text-xs text-zinc-500`} type="date" value={data.invoice.invoiceDate} onChange={(event) => editor.updateInvoice({ invoiceDate: event.target.value })} />
            </div>
          </header>
          <section className="grid gap-6 border-b border-zinc-200 py-7 md:grid-cols-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-wider text-zinc-400 uppercase">Bill to</p>
              <textarea rows={1} aria-label="Customer name" title="Click to edit customer name" className={`${previewEditField} ${previewGrowingField} mt-1 text-base font-bold leading-5`} value={data.buyer.tradeName} onChange={(event) => editor.updateBuyer({ tradeName: event.target.value })} placeholder={data.buyer.legalName || "Customer"} />
              <textarea rows={1} aria-label="Customer address line 1" title="Click to edit address" className={`${previewEditField} ${previewGrowingField} text-xs leading-5 text-zinc-600`} value={data.buyer.address1} onChange={(event) => editor.updateBuyer({ address1: event.target.value })} placeholder="Customer address" />
              <textarea rows={1} aria-label="Customer address line 2" title="Click to edit address" className={`${previewEditField} ${previewGrowingField} text-xs leading-5 text-zinc-600`} value={data.buyer.address2} onChange={(event) => editor.updateBuyer({ address2: event.target.value })} placeholder="Area / locality" />
              <div className="grid grid-cols-[1fr_1.35fr_0.7fr] gap-1">
                <input aria-label="Customer city" title="Click to edit city" className={`${previewEditField} text-xs text-zinc-600`} value={data.buyer.city} onChange={(event) => editor.updateBuyer({ city: event.target.value })} placeholder="City" />
                <select aria-label="Customer state" title="Click to edit state" className={`${previewSelectField} text-xs text-zinc-600`} value={data.buyer.stateCode} onChange={(event) => editor.updateBuyer({ stateCode: event.target.value })}><option value="">State</option>{GST_STATES.map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select>
                <input aria-label="Customer PIN code" title="Click to edit PIN code" className={`${previewEditField} text-xs text-zinc-600`} inputMode="numeric" value={data.buyer.pin} onChange={(event) => editor.updateBuyer({ pin: event.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="PIN" />
              </div>
              <label className="mt-1 flex items-center gap-1 text-xs font-semibold"><span>GSTIN</span><input aria-label="Buyer GSTIN" title="Click to edit buyer GSTIN" className={`${previewEditField} py-0.5 text-xs font-semibold uppercase`} value={data.buyer.gstin} onChange={(event) => { const gstin = event.target.value.toUpperCase().replace(/\s/g, "").slice(0, 15); editor.updateBuyer({ gstin, pan: derivePan(gstin), ...(gstin.length >= 2 ? { stateCode: gstin.slice(0, 2) } : {}) }) }} placeholder="Add GSTIN" /></label>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 self-start text-sm">
              <dt className="self-center text-zinc-500">Place of supply</dt><dd className="text-right font-medium"><select aria-label="Place of supply" title="Click to change place of supply" className={`${previewSelectField} py-1 text-right text-xs`} value={data.invoice.placeOfSupply} onChange={(event) => editor.updateInvoice({ placeOfSupply: event.target.value })}><option value="">Select state</option>{GST_STATES.map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select></dd>
              <dt className="self-center text-zinc-500">Supply type</dt><dd className="text-right font-medium"><select aria-label="Supply type" title="Click to change supply type" className={`${previewSelectField} py-1 text-right text-xs`} value={data.invoice.supplyType} onChange={(event) => editor.updateInvoice({ supplyType: event.target.value as GstInvoiceConfig["supplyType"] })}><option value="B2B">B2B</option><option value="B2C">B2C</option></select></dd>
              <dt className="self-center text-zinc-500">Due date</dt><dd className="text-right font-medium"><input aria-label="Payment due date" title="Click to edit payment due date" className={`${previewEditField} py-1 text-right text-xs`} type="date" value={data.invoice.dueDate} onChange={(event) => editor.updateInvoice({ dueDate: event.target.value })} /></dd>
              <dt className="self-center text-zinc-500">Reverse charge</dt><dd className="text-right font-medium"><select aria-label="Reverse charge" title="Click to change reverse charge" className={`${previewSelectField} py-1 text-right text-xs`} value={data.invoice.reverseCharge ? "yes" : "no"} onChange={(event) => editor.updateInvoice({ reverseCharge: event.target.value === "yes" })}><option value="no">No</option><option value="yes">Yes</option></select></dd>
            </dl>
          </section>
          <div className="overflow-x-auto py-7">
            <table className={`${compact ? "w-full text-[10px] [&_td]:px-1.5 [&_th]:px-1.5" : "w-full min-w-[650px] text-sm"} border-collapse text-left`}>
              <thead><tr className="bg-zinc-900 text-xs text-white"><th className="rounded-l-md py-3 pr-3 pl-3">Description</th><th className="px-3">HSN/SAC</th><th className="px-3 text-right">Qty</th><th className="px-3 text-right">Rate</th><th className="px-3 text-right">GST</th><th className="rounded-r-md py-3 pr-3 pl-3 text-right">Amount</th></tr></thead>
              <tbody>{totals.lines.map((item, index) => <tr className="border-b border-zinc-100" key={item.id}>
                <td className="py-4 pr-3 font-medium"><textarea rows={1} aria-label={`Item ${index + 1} description`} title="Click to edit item description" className={`${previewTableField} ${previewGrowingField} leading-4`} value={item.description} onChange={(event) => editor.updateItem(item.id, { description: event.target.value })} placeholder={`Item ${index + 1}`} /></td>
                <td className="px-3 text-zinc-500"><input aria-label={`Item ${index + 1} HSN or SAC`} title="Click to edit HSN or SAC" className={previewTableField} inputMode="numeric" value={item.hsn} onChange={(event) => editor.updateItem(item.id, { hsn: event.target.value.replace(/\D/g, "").slice(0, 8) })} placeholder="—" /></td>
                <td className="px-3 text-right"><div className="grid min-w-20 grid-cols-[1fr_1.2fr] gap-1"><input aria-label={`Item ${index + 1} quantity`} title="Click to edit quantity" className={previewTableField} type="number" min="0" step="0.01" value={item.quantity} onChange={(event) => editor.updateItem(item.id, { quantity: Number(event.target.value) })} /><select aria-label={`Item ${index + 1} unit`} title="Click to change unit" className={`${previewTableField} cursor-pointer`} value={item.unit} onChange={(event) => editor.updateItem(item.id, { unit: event.target.value })}>{["NOS", "PCS", "KGS", "MTR", "LTR", "BOX", "HRS", "DAY", "OTH"].map((unit) => <option key={unit}>{unit}</option>)}</select></div></td>
                <td className="px-3 text-right"><input aria-label={`Item ${index + 1} rate`} title="Click to edit rate" className={`${previewTableField} text-right`} type="number" min="0" step="0.01" value={item.rate} onChange={(event) => editor.updateItem(item.id, { rate: Number(event.target.value) })} /></td>
                <td className="px-3 text-right"><select aria-label={`Item ${index + 1} GST rate`} title="Click to change GST rate" className={`${previewTableField} cursor-pointer text-right`} value={item.gstRate} onChange={(event) => editor.updateItem(item.id, { gstRate: Number(event.target.value) })}>{[0, 0.1, 0.25, 1.5, 3, 5, 6, 7.5, 12, 18, 28].map((rate) => <option value={rate} key={rate}>{rate}%</option>)}</select></td>
                <td className="py-4 pl-3 text-right font-semibold">{formatInr(item.total)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <section className="ml-auto w-full max-w-sm border-t border-zinc-200 pt-5">
            <SummaryRows totals={totals} preview />
          </section>
          <p className="mt-6 text-sm font-semibold">{amountInWords(totals.grandTotal)}</p>
          <section className="mt-12 grid gap-10 border-t border-zinc-200 pt-7 md:grid-cols-2">
            <div className="space-y-5 text-sm">
              <div><p className="text-xs font-bold text-zinc-400 uppercase">Notes</p><textarea aria-label="Invoice notes" title="Click to edit notes" className={`${previewEditField} ${previewGrowingField} mt-1 min-h-16 text-xs leading-5 text-zinc-600`} value={data.invoice.notes} onChange={(event) => editor.updateInvoice({ notes: event.target.value })} placeholder="Add a note" /></div>
              <div><p className="text-xs font-bold text-zinc-400 uppercase">Terms & Conditions</p><textarea aria-label="Invoice terms and conditions" title="Click to edit terms and conditions" className={`${previewEditField} ${previewGrowingField} mt-1 min-h-24 text-xs leading-5 text-zinc-600`} value={data.invoice.terms} onChange={(event) => editor.updateInvoice({ terms: event.target.value })} placeholder="Add terms and conditions" /></div>
            </div>
            {data.invoice.showSignature ? <div className="flex min-h-28 items-end justify-end"><div className="w-48 border-t border-zinc-300 pt-2 text-center text-sm font-semibold"><input aria-label="Signature label" title="Click to edit signature label" className={`${previewEditField} text-center text-xs font-semibold`} value={data.invoice.signatureLabel} onChange={(event) => editor.updateInvoice({ signatureLabel: event.target.value })} /></div></div> : null}
          </section>
    </article>
  )
}

function InvoicePreview({ data, totals, onClose, onDownload, onPrint, editor, busy }: { data: GstInvoiceData; totals: GstInvoiceTotals; onClose: () => void; onDownload: () => void; onPrint: () => void; editor: InvoicePaperEditor; busy: boolean }) {
  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/75 p-3 backdrop-blur-md md:p-6" role="dialog" aria-modal="true" aria-label="Invoice preview">
      <div className="mx-auto mb-8 max-w-[920px]">
        <div className="sticky top-3 z-10 mb-3 flex justify-end gap-2">
          <button type="button" className={quietButton} onClick={onPrint} disabled={busy}><PiPrinter /> Print</button>
          <button type="button" className={primaryButton} onClick={onDownload} disabled={busy}><PiDownloadSimple /> {busy ? "Preparing…" : "Download PDF"}</button>
          <button type="button" className="flex size-10 items-center justify-center rounded-xl border border-white/15 bg-black/70 text-white" onClick={onClose} aria-label="Close preview"><PiX className="size-5" /></button>
        </div>
        <InvoicePaper data={data} totals={totals} editor={editor} />
      </div>
    </div>
  )
}

function SummaryRows({ totals, preview = false }: { totals: GstInvoiceTotals; preview?: boolean }) {
  const subtle = preview ? "text-zinc-500" : "text-muted-foreground"
  const rows = [
    ["Taxable value", totals.taxable],
    ["CGST", totals.cgst], ["SGST", totals.sgst], ["UTGST", totals.utgst], ["IGST", totals.igst],
    ["Cess", totals.cess], ["Round off", totals.roundOff],
  ] as const
  return (
    <dl className="space-y-3 text-sm">
      {rows.filter(([, value], index) => index === 0 || Math.abs(value) > 0.0001).map(([label, value]) => <div className="flex justify-between gap-4" key={label}><dt className={subtle}>{label}</dt><dd className="font-medium">{formatInr(value)}</dd></div>)}
      <div className={`flex justify-between gap-4 border-t pt-3 ${preview ? "border-zinc-200" : "border-border/70"}`}><dt className="font-semibold">Grand total</dt><dd className="text-lg font-bold">{formatInr(totals.grandTotal)}</dd></div>
    </dl>
  )
}

function GuidedSteps({ active, onSelect }: { active: GuideStep; onSelect: (step: GuideStep) => void }) {
  return (
    <nav aria-label="Invoice setup steps" className="grid grid-cols-4 gap-1.5 border-b border-black/12 bg-white/35 p-2 shadow-[0_8px_18px_-20px_rgba(0,0,0,0.5)] dark:border-white/[0.07] dark:bg-black/15 dark:shadow-[0_8px_20px_-18px_rgba(0,0,0,0.9)]">
      {GUIDE_STEPS.map((step, index) => {
        const selected = active === step.id
        return (
          <button
            type="button"
            key={step.id}
            aria-current={selected ? "step" : undefined}
            onClick={() => onSelect(step.id)}
            className={`group flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left outline-none transition-[background-color,color,box-shadow] duration-100 focus-visible:ring-2 focus-visible:ring-foreground/30 ${selected ? "bg-foreground text-background shadow-[0_3px_10px_-5px_rgba(0,0,0,0.45)]" : "text-neutral-600 hover:bg-black/[0.045] hover:text-foreground dark:text-neutral-400 dark:hover:bg-white/[0.045] dark:hover:text-foreground"}`}
          >
            <span className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${selected ? "bg-background/15" : "border border-current/20"}`}>{index + 1}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold">{step.label}</span>
              <span className={`mt-0.5 block truncate text-[9px] ${selected ? "opacity-65" : "opacity-75"}`}>{step.hint}</span>
            </span>
          </button>
        )
      })}
    </nav>
  )
}

function GuidedSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="border-b border-black/10 py-6 first:pt-0 last:border-b-0 last:pb-0 dark:border-white/[0.07]">
      <header className="mb-5 px-0.5">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-[11px] leading-4 text-neutral-600 dark:text-muted-foreground">{description}</p>
      </header>
      <div>{children}</div>
    </section>
  )
}

function StepActions({ onBack, onNext, nextLabel }: { onBack?: () => void; onNext?: () => void; nextLabel?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      {onBack ? <button type="button" className={quietButton} onClick={onBack}><PiArrowLeft aria-hidden="true" /> Back</button> : <span />}
      {onNext ? (
        <SoftPillButton
          type="button"
          variant="primary"
          className="text-sm font-semibold"
          contentClassName="flex h-10 items-center justify-center gap-2 px-4"
          roundedClassName="rounded-xl"
          onClick={onNext}
        >
          {nextLabel || "Continue"} <PiArrowRight aria-hidden="true" />
        </SoftPillButton>
      ) : null}
    </div>
  )
}

export function GstInvoicePage() {
  const [data, setData] = useState<GstInvoiceData>(() => createDefaultGstInvoice())
  const [activeStep, setActiveStep] = useState<GuideStep>("Details")
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit")
  const [previewOpen, setPreviewOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editorRef = useRef<HTMLDivElement | null>(null)
  const totals = useMemo(() => calculateGstInvoice(data), [data])
  const checks = useMemo(() => getComplianceChecks(data), [data])
  const completed = checks.filter((check) => check.complete).length

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = localStorage.getItem(DRAFT_KEY)
        if (stored) setData(storedInvoice(stored))
      } catch { /* Start clean if stored data is malformed. */ }
      setHydrated(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => localStorage.setItem(DRAFT_KEY, JSON.stringify(data)), 300)
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current) }
  }, [data, hydrated])

  const updateSeller = (patch: Partial<GstSeller>) => setData((current) => ({ ...current, seller: { ...current.seller, ...patch } }))
  const updateBuyer = (patch: Partial<GstBuyer>) => setData((current) => ({ ...current, buyer: { ...current.buyer, ...patch } }))
  const updateInvoice = (patch: Partial<GstInvoiceConfig>) => setData((current) => ({ ...current, invoice: { ...current.invoice, ...patch } }))
  const updateOther = (patch: Partial<GstOtherCharges>) => setData((current) => ({ ...current, other: { ...current.other, ...patch } }))
  const updateItem = (id: string, patch: Partial<GstLineItem>) => setData((current) => ({ ...current, items: current.items.map((item) => item.id === id ? { ...item, ...patch } : item) }))
  const previewEditor: InvoicePaperEditor = { updateSeller, updateBuyer, updateInvoice, updateItem }
  const selectStep = (step: GuideStep) => {
    setActiveStep(step)
    editorRef.current?.scrollTo({ top: 0, behavior: "smooth" })
  }

  const saveTemplate = () => {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify({ seller: data.seller, invoice: { ...data.invoice, invoiceNumber: "", invoiceDate: "", dueDate: "" }, other: data.other }))
    toast.success("Template saved on this device")
  }

  const downloadPdf = async (print = false) => {
    const printWindow = print ? window.open("about:blank", "_blank") : null
    if (print && !printWindow) {
      toast.error("Allow pop-ups to open the printable PDF")
      return
    }
    if (printWindow) printWindow.opener = null

    setBusy(true)
    try {
      const bytes = await buildInvoicePdf(data, totals)
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" })
      if (print) {
        const url = URL.createObjectURL(blob)
        printWindow!.location.href = url
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
      } else {
        downloadBlob(blob, `${sanitizeFileName(data.invoice.invoiceNumber)}.pdf`)
        toast.success("Invoice PDF downloaded")
      }
    } catch {
      printWindow?.close()
      toast.error("Could not create the PDF")
    } finally { setBusy(false) }
  }

  const resetInvoice = () => {
    if (!window.confirm("Reset this invoice? Your saved template will stay available.")) return
    const fresh = createDefaultGstInvoice()
    try {
      const template = localStorage.getItem(TEMPLATE_KEY)
      if (template) {
        const parsed = JSON.parse(template) as Partial<GstInvoiceData>
        fresh.seller = { ...fresh.seller, ...parsed.seller }
        fresh.invoice = { ...fresh.invoice, ...parsed.invoice, invoiceNumber: fresh.invoice.invoiceNumber, invoiceDate: fresh.invoice.invoiceDate }
        fresh.other = { ...fresh.other, ...parsed.other }
      }
    } catch { /* Keep fresh defaults. */ }
    setData(fresh)
    setActiveStep("Details")
    toast.success("Invoice reset")
  }

  const itemsEditor = <ItemsForm items={data.items} totals={totals} onChange={updateItem} onAdd={() => setData((current) => ({ ...current, items: [...current.items, createGstLineItem()] }))} onDuplicate={(id) => setData((current) => ({ ...current, items: current.items.flatMap((item) => item.id === id ? [item, { ...item, id: crypto.randomUUID() }] : [item]) }))} onDelete={(id) => setData((current) => ({ ...current, items: current.items.length === 1 ? current.items : current.items.filter((item) => item.id !== id) }))} />

  return (
    <div className="gst-invoice-workspace min-h-full px-2 pb-2 pt-10 font-sans md:pr-3 md:pb-3 md:pl-0 md:pt-10">
      <div className="mx-auto isolate overflow-hidden">
        <div className="relative z-20 flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-black/12 bg-white/25 px-3 py-2 shadow-[0_8px_22px_-20px_rgba(0,0,0,0.48)] backdrop-blur-sm dark:border-white/[0.07] dark:bg-black/10 dark:shadow-[0_8px_24px_-18px_rgba(0,0,0,0.9)] md:px-4">
          <div className="flex items-center gap-2">
            <PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 w-28 items-center justify-center gap-2" roundedClassName="rounded-lg" onClick={saveTemplate}><PiFloppyDisk className="size-3.5 shrink-0" aria-hidden="true" /> Save template</PixelSoftPillButton>
            <PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 w-28 items-center justify-center gap-2" roundedClassName="rounded-lg" onClick={resetInvoice}><PiArrowCounterClockwise className="size-3.5 shrink-0" aria-hidden="true" /> Reset</PixelSoftPillButton>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="hidden items-center gap-2 sm:flex"><span className="text-[11px] font-medium text-neutral-600 dark:text-muted-foreground">GST ready</span><div className="h-1.5 w-20 overflow-hidden rounded-full bg-neutral-300 dark:bg-muted"><div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${completed / checks.length * 100}%` }} /></div><span className="text-[11px] font-semibold text-foreground">{completed}/{checks.length}</span></div>
            <div className="flex rounded-lg border border-border bg-background p-0.5 lg:hidden"><button className={`h-7 rounded-md px-3 text-[11px] font-medium ${mobileView === "edit" ? "bg-foreground text-background" : "text-muted-foreground"}`} onClick={() => setMobileView("edit")}>Edit</button><button className={`h-7 rounded-md px-3 text-[11px] font-medium ${mobileView === "preview" ? "bg-foreground text-background" : "text-muted-foreground"}`} onClick={() => setMobileView("preview")}>Preview</button></div>
            <PixelSoftPillButton type="button" className="hidden text-[11px] font-medium sm:block" contentClassName="flex h-8 w-28 items-center justify-center gap-2" roundedClassName="rounded-lg" onClick={() => setPreviewOpen(true)}><PiArrowsOutSimple className="size-3.5 shrink-0" aria-hidden="true" /> Full preview</PixelSoftPillButton>
            <PixelSoftPillButton type="button" className="hidden text-[11px] font-medium disabled:pointer-events-none disabled:opacity-50 sm:block" contentClassName="flex h-8 w-28 items-center justify-center gap-2" roundedClassName="rounded-lg" onClick={() => void downloadPdf(true)} disabled={busy}><PiPrinter className="size-3.5 shrink-0" aria-hidden="true" /> Print</PixelSoftPillButton>
            <SoftPillButton type="button" variant="primary" aria-busy={busy} className="text-[11px] font-semibold disabled:pointer-events-none disabled:opacity-50" contentClassName="flex h-8 w-28 items-center justify-center gap-2" roundedClassName="rounded-lg" onClick={() => void downloadPdf()} disabled={busy}><PiDownloadSimple className="size-3.5 shrink-0" aria-hidden="true" /> {busy ? "Preparing…" : "Download"}</SoftPillButton>
          </div>
        </div>

        <div className="grid lg:h-[calc(100svh-8.25rem)] lg:grid-cols-[minmax(430px,0.92fr)_minmax(520px,1.08fr)]">
          <main className={`${mobileView === "preview" ? "hidden lg:flex" : "flex"} relative z-10 min-h-0 min-w-0 flex-col overflow-hidden border-r border-black/15 bg-white/15 shadow-[10px_0_30px_-28px_rgba(0,0,0,0.55)] dark:border-border/70 dark:bg-transparent dark:shadow-[12px_0_34px_-28px_rgba(0,0,0,0.95)]`}>
            <div className="grid grid-cols-2 gap-px border-b border-black/15 bg-black/15 shadow-[0_8px_18px_-20px_rgba(0,0,0,0.5)] dark:border-border/70 dark:bg-border/70 dark:shadow-[0_8px_20px_-18px_rgba(0,0,0,0.9)] sm:grid-cols-4">
              {checks.map((check) => <div className="flex items-center gap-2 bg-neutral-100/90 px-3 py-2 text-[10px] dark:bg-background/35" key={check.label}>{check.complete ? <PiCheckCircleFill className="size-3.5 shrink-0 text-foreground" /> : <PiCircle className="size-3.5 shrink-0 text-neutral-500 dark:text-muted-foreground/55" />}<span className={check.complete ? "font-medium text-foreground" : "text-neutral-600 dark:text-muted-foreground"}>{check.label}</span></div>)}
            </div>
            <GuidedSteps active={activeStep} onSelect={selectStep} />
            <div ref={editorRef} className="min-h-0 flex-1 space-y-0 overflow-y-auto overscroll-contain px-4 py-5 [scrollbar-color:rgba(128,128,128,0.45)_transparent] [scrollbar-width:thin] md:px-6 md:py-6">
              {activeStep === "Details" ? <>
                <GuidedSection title="Seller details" description="Business identity and GST registration"><SellerForm value={data.seller} onChange={updateSeller} /></GuidedSection>
                <GuidedSection title="Customer details" description="Billing identity, GSTIN and delivery address"><BuyerForm value={data.buyer} onChange={updateBuyer} /></GuidedSection>
                <GuidedSection title="Invoice details" description="Invoice number, dates, supply type and terms"><InvoiceForm value={data.invoice} onChange={updateInvoice} /></GuidedSection>
              </> : null}
              {activeStep === "Items" ? <>
                <GuidedSection title={`Line items · ${data.items.length}`} description="Products, services, HSN/SAC, quantities and GST">{itemsEditor}</GuidedSection>
              </> : null}
              {activeStep === "Payment" ? <>
                <GuidedSection title="Payment details" description="Bank account and payment information shown with your invoice"><SellerPaymentForm value={data.seller} onChange={updateSeller} /></GuidedSection>
                <GuidedSection title="Charges & total" description="Shipping, additional charges and final invoice amount"><OtherForm value={data.other} totals={totals} onChange={updateOther} /></GuidedSection>
              </> : null}
              {activeStep === "Review" ? <>
                <GuidedSection title="Review & finish" description="Check the required GST details before downloading">
                  <div className="space-y-5">
                    <div className="grid border-y border-black/10 sm:grid-cols-2 dark:border-white/[0.07]">
                      {checks.map((check) => (
                        <div key={check.label} className="flex items-center gap-2 border-b border-black/10 px-1 py-3 text-xs last:border-b-0 odd:sm:border-r dark:border-white/[0.07]">
                          {check.complete ? <PiCheckCircleFill className="size-4 shrink-0 text-foreground" aria-hidden="true" /> : <PiCircle className="size-4 shrink-0 text-muted-foreground/55" aria-hidden="true" />}
                          <span className={check.complete ? "font-medium text-foreground" : "text-muted-foreground"}>{check.label}</span>
                        </div>
                      ))}
                    </div>
                    <div className="border-y border-black/10 py-5 dark:border-white/[0.07]">
                      <SummaryRows totals={totals} />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <button type="button" className={quietButton} onClick={() => setPreviewOpen(true)}><PiArrowsOutSimple aria-hidden="true" /> Full preview</button>
                      <button type="button" className={primaryButton} onClick={() => void downloadPdf()} disabled={busy}><PiDownloadSimple aria-hidden="true" /> {busy ? "Preparing…" : "Download PDF"}</button>
                    </div>
                  </div>
                </GuidedSection>
              </> : null}
            </div>
            <div className="relative z-20 shrink-0 border-t border-black/12 bg-background/90 px-4 py-3 shadow-[0_-12px_30px_-24px_rgba(0,0,0,0.55)] backdrop-blur-xl dark:border-white/[0.07] dark:bg-background/88 dark:shadow-[0_-14px_34px_-24px_rgba(0,0,0,0.9)] md:px-5">
              {activeStep === "Details" ? <StepActions onNext={() => selectStep("Items")} nextLabel="Continue to items" /> : null}
              {activeStep === "Items" ? <StepActions onBack={() => selectStep("Details")} onNext={() => selectStep("Payment")} nextLabel="Continue to payment" /> : null}
              {activeStep === "Payment" ? <StepActions onBack={() => selectStep("Items")} onNext={() => selectStep("Review")} nextLabel="Review invoice" /> : null}
              {activeStep === "Review" ? <StepActions onBack={() => selectStep("Payment")} /> : null}
            </div>
          </main>

          <aside className={`${mobileView === "edit" ? "hidden lg:flex" : "flex"} min-h-0 min-w-0 flex-col overflow-hidden bg-neutral-200/70 dark:bg-background/25`}>
            <div className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-black/12 bg-white/25 px-4 py-1.5 dark:border-border/70 dark:bg-transparent">
              <div className="min-w-0"><p className="text-xs font-semibold text-foreground">Live invoice</p><p className="truncate text-[10px] text-muted-foreground">Click any value to edit it directly</p></div>
              <div className="text-right"><p className="text-[10px] text-muted-foreground">Grand total</p><p className="text-sm font-bold text-foreground">{formatInr(totals.grandTotal)}</p></div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-color:rgba(128,128,128,0.45)_transparent] [scrollbar-width:thin] md:p-7 md:pb-12">
              <InvoicePaper data={data} totals={totals} compact editor={previewEditor} />
            </div>
          </aside>
        </div>
      </div>
      {previewOpen ? <InvoicePreview data={data} totals={totals} onClose={() => setPreviewOpen(false)} onDownload={() => void downloadPdf()} onPrint={() => void downloadPdf(true)} editor={previewEditor} busy={busy} /> : null}
    </div>
  )
}

function storedInvoice(raw: string) {
  const fresh = createDefaultGstInvoice()
  const parsed = JSON.parse(raw) as Partial<GstInvoiceData>
  return {
    seller: { ...fresh.seller, ...parsed.seller },
    buyer: { ...fresh.buyer, ...parsed.buyer },
    invoice: { ...fresh.invoice, ...parsed.invoice },
    items: Array.isArray(parsed.items) && parsed.items.length ? parsed.items.map((item, index) => ({ ...createGstLineItem(`item-${index + 1}`), ...item })) : fresh.items,
    other: { ...fresh.other, ...parsed.other },
  }
}

function SellerForm({ value, onChange }: { value: GstSeller; onChange: (patch: Partial<GstSeller>) => void }) {
  const uploadLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 2_000_000) { toast.error("Choose a logo smaller than 2 MB"); return }
    const reader = new FileReader()
    reader.onload = () => onChange({ logo: String(reader.result) })
    reader.readAsDataURL(file)
  }
  const updateGstin = (gstin: string) => {
    const normalized = gstin.toUpperCase().replace(/\s/g, "").slice(0, 15)
    onChange({ gstin: normalized, pan: derivePan(normalized), ...(normalized.length >= 2 ? { stateCode: normalized.slice(0, 2) } : {}) })
  }
  return <div className="space-y-5">
    <div className="grid gap-4 md:grid-cols-[88px_1fr]">
      <label className="flex size-[88px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-border bg-muted/25 text-muted-foreground transition-colors hover:bg-muted/50">
        {value.logo ? <Image src={value.logo} alt="Seller logo" width={88} height={88} unoptimized className="size-full object-contain p-2" /> : <><PiImage className="size-5" /><span className="mt-1 text-[11px]">Logo</span></>}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={uploadLogo} />
      </label>
      <div className="grid gap-4">
        <Field label="Trade / Brand Name" required><input className={inputClass} value={value.tradeName} onChange={(e) => onChange({ tradeName: e.target.value })} placeholder="Your brand or trade name" /></Field>
        <Field label="Legal Name (as per GST Registration)"><input className={inputClass} value={value.legalName} onChange={(e) => onChange({ legalName: e.target.value })} placeholder="Full legal business name" /></Field>
      </div>
    </div>
    <SectionLabel>GST registration</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="GSTIN" required hint={value.gstin && !GSTIN_PATTERN.test(value.gstin) ? "Enter a valid 15-character GSTIN" : "15-character GST identification number"}><input className={inputClass} value={value.gstin} onChange={(e) => updateGstin(e.target.value)} placeholder="27AAPFU0939F1ZV" /></Field>
      <Field label="PAN" hint="Auto-filled from GSTIN (characters 3–12)"><input className={inputClass} value={value.pan} onChange={(e) => onChange({ pan: e.target.value.toUpperCase().slice(0, 10) })} placeholder="AAPFU0939F" /></Field>
    </div>
    <SectionLabel>Business address</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Address line 1" required><input className={inputClass} value={value.address1} onChange={(e) => onChange({ address1: e.target.value })} placeholder="Building / Street" /></Field>
      <Field label="Address line 2"><input className={inputClass} value={value.address2} onChange={(e) => onChange({ address2: e.target.value })} placeholder="Area / Locality" /></Field>
      <Field label="City" required><input className={inputClass} value={value.city} onChange={(e) => onChange({ city: e.target.value })} placeholder="Mumbai" /></Field>
      <Field label="State" required><StateSelect value={value.stateCode} onChange={(stateCode) => onChange({ stateCode })} /></Field>
      <Field label="PIN code"><input className={inputClass} inputMode="numeric" value={value.pin} onChange={(e) => onChange({ pin: e.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="400001" /></Field>
      <Field label="Phone"><input className={inputClass} type="tel" value={value.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+91 98765 43210" /></Field>
      <Field label="Email"><input className={inputClass} type="email" value={value.email} onChange={(e) => onChange({ email: e.target.value })} placeholder="billing@company.com" /></Field>
      <Field label="Website"><input className={inputClass} value={value.website} onChange={(e) => onChange({ website: e.target.value })} placeholder="www.company.com" /></Field>
    </div>
  </div>
}

function SellerPaymentForm({ value, onChange }: { value: GstSeller; onChange: (patch: Partial<GstSeller>) => void }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Bank name"><input className={inputClass} value={value.bankName} onChange={(e) => onChange({ bankName: e.target.value })} placeholder="HDFC Bank" /></Field>
      <Field label="Account number"><input className={inputClass} value={value.accountNumber} onChange={(e) => onChange({ accountNumber: e.target.value })} placeholder="Account number" /></Field>
      <Field label="IFSC"><input className={inputClass} value={value.ifsc} onChange={(e) => onChange({ ifsc: e.target.value.toUpperCase() })} placeholder="HDFC0001234" /></Field>
      <Field label="UPI ID"><input className={inputClass} value={value.upi} onChange={(e) => onChange({ upi: e.target.value })} placeholder="business@upi" /></Field>
    </div>
  )
}

function BuyerForm({ value, onChange }: { value: GstBuyer; onChange: (patch: Partial<GstBuyer>) => void }) {
  const updateGstin = (gstin: string) => {
    const normalized = gstin.toUpperCase().replace(/\s/g, "").slice(0, 15)
    onChange({ gstin: normalized, pan: derivePan(normalized), ...(normalized.length >= 2 ? { stateCode: normalized.slice(0, 2) } : {}) })
  }
  return <div className="space-y-5">
    <SectionLabel>Customer details</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Trade / Business Name" required><input id="gst-buyer-trade-name" className={inputClass} value={value.tradeName} onChange={(e) => onChange({ tradeName: e.target.value })} placeholder="Customer business name" /></Field>
      <Field label="Legal Name"><input className={inputClass} value={value.legalName} onChange={(e) => onChange({ legalName: e.target.value })} placeholder="Full legal name" /></Field>
      <Field label="GSTIN" hint="Required for B2B invoices"><input className={inputClass} value={value.gstin} onChange={(e) => updateGstin(e.target.value)} placeholder="27XXXXX0000X1ZX" /></Field>
      <Field label="PAN"><input className={inputClass} value={value.pan} onChange={(e) => onChange({ pan: e.target.value.toUpperCase().slice(0, 10) })} placeholder="XXXXX0000X" /></Field>
    </div>
    <SectionLabel>Billing address</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Address line 1" required><input className={inputClass} value={value.address1} onChange={(e) => onChange({ address1: e.target.value })} placeholder="Building / Street" /></Field>
      <Field label="Address line 2"><input className={inputClass} value={value.address2} onChange={(e) => onChange({ address2: e.target.value })} placeholder="Area / Locality" /></Field>
      <Field label="City" required><input className={inputClass} value={value.city} onChange={(e) => onChange({ city: e.target.value })} placeholder="City" /></Field>
      <Field label="State" required><StateSelect value={value.stateCode} onChange={(stateCode) => onChange({ stateCode })} /></Field>
      <Field label="PIN code"><input className={inputClass} inputMode="numeric" value={value.pin} onChange={(e) => onChange({ pin: e.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="400001" /></Field>
      <Field label="Phone"><input className={inputClass} type="tel" value={value.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+91 98765 43210" /></Field>
      <Field label="Email"><input className={inputClass} type="email" value={value.email} onChange={(e) => onChange({ email: e.target.value })} placeholder="customer@email.com" /></Field>
    </div>
    <SectionLabel>Purchase order (optional)</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="P.O. Number"><input className={inputClass} value={value.poNumber} onChange={(e) => onChange({ poNumber: e.target.value })} placeholder="PO-2026-001" /></Field>
      <Field label="P.O. Date"><input className={inputClass} type="date" value={value.poDate} onChange={(e) => onChange({ poDate: e.target.value })} /></Field>
    </div>
  </div>
}

function InvoiceForm({ value, onChange }: { value: GstInvoiceConfig; onChange: (patch: Partial<GstInvoiceConfig>) => void }) {
  return <div className="space-y-5">
    <SectionLabel>Invoice configuration</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Invoice type" required><select className={inputClass} value={value.invoiceType} onChange={(e) => onChange({ invoiceType: e.target.value as GstInvoiceConfig["invoiceType"] })}><option>Tax Invoice</option><option>Bill of Supply</option><option>Export Invoice</option></select></Field>
      <Field label="Supply type"><select className={inputClass} value={value.supplyType} onChange={(e) => onChange({ supplyType: e.target.value as GstInvoiceConfig["supplyType"] })}><option value="B2B">B2B — Business to Business</option><option value="B2C">B2C — Business to Consumer</option></select></Field>
      <Field label="Invoice number" required hint="Maximum 16 characters under GST invoice rules"><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><input className={inputClass} value={value.invoiceNumber} maxLength={16} onChange={(e) => onChange({ invoiceNumber: e.target.value })} /><SoftPillButton type="button" className="text-xs font-medium" contentClassName="flex h-11 items-center px-4" roundedClassName="rounded-xl" onClick={() => onChange({ invoiceNumber: generateInvoiceNumber(value.invoiceNumber, value.invoiceDate) })}>Auto</SoftPillButton></div></Field>
      <Field label="Invoice date" required><input className={inputClass} type="date" value={value.invoiceDate} onChange={(e) => onChange({ invoiceDate: e.target.value })} /></Field>
      <Field label="Payment due date"><input className={inputClass} type="date" value={value.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} /></Field>
      <Field label="Place of supply" required hint="State where goods or services are consumed"><StateSelect value={value.placeOfSupply} onChange={(placeOfSupply) => onChange({ placeOfSupply })} placeholder="Select place of supply" /></Field>
    </div>
    <label className="flex cursor-pointer items-center gap-3 border-y border-border/70 py-4"><input className="size-4 accent-foreground" type="checkbox" checked={value.reverseCharge} onChange={(e) => onChange({ reverseCharge: e.target.checked })} /><span><span className="block text-sm font-medium">Reverse charge applicable</span><span className="mt-0.5 block text-[11px] text-muted-foreground">Buyer is liable to pay GST directly where applicable</span></span></label>
    <SectionLabel>Display options</SectionLabel>
    <Field label="Signature block label" className="max-w-sm"><input className={inputClass} value={value.signatureLabel} onChange={(e) => onChange({ signatureLabel: e.target.value })} /></Field>
    <div className="grid gap-3">
      <label className="flex items-center gap-3 text-sm font-medium"><input className="size-4 accent-foreground" type="checkbox" checked={value.showSignature} onChange={(e) => onChange({ showSignature: e.target.checked })} />Show signature block</label>
      <label className="flex items-start gap-3 text-sm font-medium"><input className="mt-0.5 size-4 accent-foreground" type="checkbox" checked={value.roundOff} onChange={(e) => onChange({ roundOff: e.target.checked })} /><span>Round off grand total<span className="block text-[11px] font-normal text-muted-foreground">Rounds to the nearest rupee and shows the adjustment</span></span></label>
    </div>
    <SectionLabel>Notes & terms</SectionLabel>
    <Field label="Notes (shown on invoice)"><textarea className={textareaClass} value={value.notes} onChange={(e) => onChange({ notes: e.target.value })} /></Field>
    <Field label="Terms & Conditions"><textarea className={`${textareaClass} min-h-36`} value={value.terms} onChange={(e) => onChange({ terms: e.target.value })} /></Field>
  </div>
}

function ItemsForm({ items, totals, onChange, onAdd, onDuplicate, onDelete }: { items: GstLineItem[]; totals: GstInvoiceTotals; onChange: (id: string, patch: Partial<GstLineItem>) => void; onAdd: () => void; onDuplicate: (id: string) => void; onDelete: (id: string) => void }) {
  return <div>
    <div className="mb-4 flex items-center justify-between gap-4"><div><h2 className="text-sm font-semibold">Line items</h2><p className="mt-1 text-[11px] text-muted-foreground">Add an HSN code for goods or SAC code for services.</p></div><button className={primaryButton} onClick={onAdd}><PiPlus /> Add item</button></div>
    <div className="border-t border-border/70">
      {items.map((item, index) => {
        const total = totals.lines.find((line) => line.id === item.id)
        return <article key={item.id} className="border-b border-border/70 py-5">
          <header className="mb-4 flex items-center justify-between"><span className="text-xs font-semibold text-foreground">Item {String(index + 1).padStart(2, "0")}</span><div className="flex gap-1"><button className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onDuplicate(item.id)} aria-label="Duplicate item"><PiCopy /></button><button className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30" onClick={() => onDelete(item.id)} disabled={items.length === 1} aria-label="Delete item"><PiTrash /></button></div></header>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Description of goods / services" required className="md:col-span-3"><textarea className={textareaClass} value={item.description} onChange={(e) => onChange(item.id, { description: e.target.value })} placeholder="Full description of goods or service…" /></Field>
            <Field label="HSN / SAC code"><input className={inputClass} value={item.hsn} onChange={(e) => onChange(item.id, { hsn: e.target.value.replace(/\D/g, "").slice(0, 8) })} placeholder={item.isService ? "9983" : "8471"} /></Field>
            <Field label="Unit"><select className={inputClass} value={item.unit} onChange={(e) => onChange(item.id, { unit: e.target.value })}>{["NOS", "PCS", "KGS", "MTR", "LTR", "BOX", "HRS", "DAY", "OTH"].map((unit) => <option key={unit}>{unit}</option>)}</select></Field>
            <Field label="Quantity" required><input className={inputClass} type="number" min="0" step="0.01" value={item.quantity} onChange={(e) => onChange(item.id, { quantity: Number(e.target.value) })} /></Field>
            <Field label="Rate per unit (₹)" required><input className={inputClass} type="number" min="0" step="0.01" value={item.rate} onChange={(e) => onChange(item.id, { rate: Number(e.target.value) })} /></Field>
            <Field label="Discount"><div className="grid grid-cols-[1fr_90px] gap-2"><input className={inputClass} type="number" min="0" step="0.01" value={item.discount} onChange={(e) => onChange(item.id, { discount: Number(e.target.value) })} /><select className={inputClass} value={item.discountType} onChange={(e) => onChange(item.id, { discountType: e.target.value as GstLineItem["discountType"] })}><option value="percent">%</option><option value="flat">₹</option></select></div></Field>
            <Field label="GST rate"><select className={inputClass} value={item.gstRate} onChange={(e) => onChange(item.id, { gstRate: Number(e.target.value) })}>{[0, 0.1, 0.25, 1.5, 3, 5, 6, 7.5, 12, 18, 28].map((rate) => <option value={rate} key={rate}>{rate}%</option>)}</select></Field>
            <Field label="Cess rate"><input className={inputClass} type="number" min="0" step="0.01" value={item.cessRate} onChange={(e) => onChange(item.id, { cessRate: Number(e.target.value) })} /></Field>
            <label className="flex items-center gap-3 self-end pb-3 text-sm"><input className="size-4 accent-foreground" type="checkbox" checked={item.isService} onChange={(e) => onChange(item.id, { isService: e.target.checked })} />Service item (SAC)</label>
          </div>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-border/60 border-y border-border/60 text-center text-xs"><div className="py-3"><dt className="text-muted-foreground">Taxable</dt><dd className="mt-1 font-semibold">{formatInr(total?.taxable ?? 0)}</dd></div><div className="py-3"><dt className="text-muted-foreground">Tax</dt><dd className="mt-1 font-semibold">{formatInr((total?.tax ?? 0) + (total?.cess ?? 0))}</dd></div><div className="py-3"><dt className="text-muted-foreground">Line total</dt><dd className="mt-1 font-semibold">{formatInr(total?.total ?? 0)}</dd></div></dl>
        </article>
      })}
    </div>
    <button className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border text-sm text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground" onClick={onAdd}><PiPlus /> Add another item</button>
  </div>
}

function OtherForm({ value, totals, onChange }: { value: GstOtherCharges; totals: GstInvoiceTotals; onChange: (patch: Partial<GstOtherCharges>) => void }) {
  return <div className="space-y-5">
    <SectionLabel>Additional charges</SectionLabel>
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Shipping charges (₹)"><input className={inputClass} type="number" min="0" step="0.01" value={value.shipping} onChange={(e) => onChange({ shipping: Number(e.target.value) })} /></Field>
      <Field label="GST on shipping"><select className={inputClass} value={value.shippingGstRate} onChange={(e) => onChange({ shippingGstRate: Number(e.target.value) })}>{[0, 5, 12, 18, 28].map((rate) => <option key={rate} value={rate}>{rate}%</option>)}</select></Field>
      <Field label="Other charges (₹)"><input className={inputClass} type="number" min="0" step="0.01" value={value.other} onChange={(e) => onChange({ other: Number(e.target.value) })} /></Field>
      <Field label="Other charges label"><input className={inputClass} value={value.otherLabel} onChange={(e) => onChange({ otherLabel: e.target.value })} placeholder="Packaging, handling…" /></Field>
    </div>
    <SectionLabel>Invoice summary</SectionLabel>
    <div className="border-y border-border/70 py-5"><SummaryRows totals={totals} /><p className="mt-5 border-t border-border/60 pt-4 text-xs italic text-muted-foreground">{amountInWords(totals.grandTotal)}</p></div>
  </div>
}

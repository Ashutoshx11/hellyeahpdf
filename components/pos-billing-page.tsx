"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  PiArrowCounterClockwise,
  PiArrowLeft,
  PiBarcode,
  PiBank,
  PiCaretDown,
  PiCheck,
  PiClockCounterClockwise,
  PiCreditCard,
  PiDownloadSimple,
  PiGearSix,
  PiMagnifyingGlass,
  PiMinus,
  PiMoney,
  PiPause,
  PiPencilSimple,
  PiPlus,
  PiPrinter,
  PiReceipt,
  PiShareNetwork,
  PiShoppingCartSimple,
  PiStorefront,
  PiTrash,
  PiWallet,
  PiX,
} from "react-icons/pi"
import { toast } from "sonner"

import PixelSoftPillButton from "@/components/pixel-perfect/soft-pill-button"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import {
  DEFAULT_POS_PRODUCTS,
  DEFAULT_POS_SHOP,
  calculatePosBill,
  createPosBillNumber,
  createPosDraft,
  formatPosMoney,
  type PosCartLine,
  type PosDraft,
  type PosPaymentMethod,
  type PosProduct,
  type PosReceipt,
  type PosShop,
  type PosTotals,
} from "@/lib/pos-billing"

const DRAFT_KEY = "hell-yeah-pdf-pos-draft"
const PRODUCTS_KEY = "hell-yeah-pdf-pos-products"
const SHOP_KEY = "hell-yeah-pdf-pos-shop"
const HELD_KEY = "hell-yeah-pdf-pos-held"
const RECEIPTS_KEY = "hell-yeah-pdf-pos-receipts"

type PosStage = "sale" | "payment" | "receipt"
type HeldBill = { id: string; createdAt: string; draft: PosDraft }

const fieldClass = "h-10 w-full rounded-xl border border-border/80 bg-background/80 px-3 text-sm text-foreground shadow-sm outline-none transition-[border-color,box-shadow,background-color] duration-100 placeholder:text-muted-foreground/55 hover:border-foreground/25 focus:border-foreground/45 focus:ring-2 focus:ring-foreground/10 dark:border-white/12 dark:bg-white/[0.035] dark:shadow-none dark:hover:border-white/20 dark:[color-scheme:dark]"
const compactFieldClass = "h-9 w-full rounded-lg border border-border/75 bg-background px-2.5 text-xs text-foreground outline-none transition-[border-color,box-shadow] duration-100 placeholder:text-muted-foreground/55 focus:border-foreground/40 focus:ring-2 focus:ring-foreground/10 dark:border-white/12 dark:bg-black/15 dark:[color-scheme:dark]"
const quietIconButton = "inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card text-muted-foreground outline-none transition-[background-color,color,transform] duration-100 hover:bg-muted hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-foreground/20 dark:border-white/10 dark:bg-white/[0.045] dark:hover:bg-white/[0.08]"

function clampNumber(value: string, minimum = 0, maximum = Number.POSITIVE_INFINITY) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0))
}

function safeStoredValue<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? { ...fallback, ...JSON.parse(value) } : fallback
  } catch {
    return fallback
  }
}

function safeStoredArray<T>(key: string, fallback: T[]): T[] {
  try {
    const value = localStorage.getItem(key)
    const parsed = value ? JSON.parse(value) : fallback
    return Array.isArray(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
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

function receiptText(receipt: PosReceipt, totals: PosTotals) {
  return [
    receipt.shop.name,
    `Bill ${receipt.id}`,
    ...totals.lines.map((line) => `${line.product.name} × ${line.quantity} — ${formatPosMoney(line.total)}`),
    `Total — ${formatPosMoney(totals.total)}`,
    `Paid via ${receipt.draft.paymentMethod}`,
  ].join("\n")
}

async function buildReceiptPdf(receipt: PosReceipt) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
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
  totalRow("Taxable", totals.taxable)
  totalRow("GST", totals.tax)
  if (totals.discount > 0.004) totalRow("Discount", -totals.discount)
  totalRow("TOTAL", totals.total, true)
  draw(`Paid via ${receipt.draft.paymentMethod}`, 16, 7, false, muted)
  y -= 20
  rule()
  y -= 18
  center(receipt.shop.footer, 8, true)
  y -= 14
  center("Generated locally by Hell Yeah PDF", 6, false, muted)
  return document.save()
}

function Overlay({ title, description, onClose, children, footer }: { title: string; description?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.currentTarget === event.target) onClose() }}>
      <div className="flex max-h-[min(88svh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-black/12 bg-background shadow-2xl dark:border-white/12">
        <header className="flex items-start justify-between gap-4 border-b border-border/70 px-5 py-4">
          <div><h2 className="text-sm font-semibold text-foreground">{title}</h2>{description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}</div>
          <button type="button" className={quietIconButton} onClick={onClose} aria-label={`Close ${title}`}><PiX aria-hidden="true" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <footer className="border-t border-border/70 bg-muted/20 px-5 py-3">{footer}</footer> : null}
      </div>
    </div>
  )
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>{children}{hint ? <span className="mt-1.5 block text-[10px] leading-4 text-muted-foreground/65">{hint}</span> : null}</label>
}

export function PosBillingPage() {
  const [stage, setStage] = useState<PosStage>("sale")
  const [draft, setDraft] = useState<PosDraft>(() => createPosDraft())
  const [products, setProducts] = useState<PosProduct[]>(DEFAULT_POS_PRODUCTS)
  const [shop, setShop] = useState<PosShop>(DEFAULT_POS_SHOP)
  const [heldBills, setHeldBills] = useState<HeldBill[]>([])
  const [receipt, setReceipt] = useState<PosReceipt | null>(null)
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("All")
  const [hydrated, setHydrated] = useState(false)
  const [busy, setBusy] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const [productEditor, setProductEditor] = useState<PosProduct | null | "new">(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const totals = useMemo(() => calculatePosBill(draft, products, shop.pricesIncludeGst), [draft, products, shop.pricesIncludeGst])
  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map((product) => product.category).filter(Boolean))).sort()], [products])
  const visibleProducts = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return products.filter((product) => (category === "All" || product.category === category) && (!needle || [product.name, product.barcode, product.hsn, product.category].some((value) => value.toLowerCase().includes(needle))))
  }, [category, products, query])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setProducts(safeStoredArray(PRODUCTS_KEY, DEFAULT_POS_PRODUCTS))
      setShop(safeStoredValue(SHOP_KEY, DEFAULT_POS_SHOP))
      setDraft(safeStoredValue(DRAFT_KEY, createPosDraft()))
      setHeldBills(safeStoredArray(HELD_KEY, []))
      setHydrated(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products))
    localStorage.setItem(SHOP_KEY, JSON.stringify(shop))
    localStorage.setItem(HELD_KEY, JSON.stringify(heldBills))
  }, [draft, heldBills, hydrated, products, shop])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === "Escape") {
        setSettingsOpen(false)
        setHeldOpen(false)
        setProductEditor(null)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const addProduct = (productId: string) => {
    const product = products.find((item) => item.id === productId)
    if (!product) return
    setDraft((current) => {
      const existing = current.cart.find((line) => line.productId === productId)
      if (existing && product.stock !== null && existing.quantity >= product.stock) {
        toast.error("No more stock available")
        return current
      }
      return {
        ...current,
        cart: existing
          ? current.cart.map((line) => line.productId === productId ? { ...line, quantity: line.quantity + 1 } : line)
          : [...current.cart, { productId, quantity: 1, discount: 0 }],
      }
    })
  }

  const updateLine = (productId: string, patch: Partial<PosCartLine>) => setDraft((current) => ({ ...current, cart: current.cart.map((line) => line.productId === productId ? { ...line, ...patch } : line) }))
  const removeLine = (productId: string) => setDraft((current) => ({ ...current, cart: current.cart.filter((line) => line.productId !== productId) }))

  const resetSale = (ask = true) => {
    if (ask && draft.cart.length && !window.confirm("Start a new bill? The current items will be cleared.")) return
    setDraft(createPosDraft())
    setReceipt(null)
    setStage("sale")
    setQuery("")
  }

  const holdBill = () => {
    if (!draft.cart.length) return toast.error("Add at least one product first")
    const held: HeldBill = { id: createPosBillNumber(), createdAt: new Date().toISOString(), draft }
    setHeldBills((current) => [held, ...current].slice(0, 20))
    setDraft(createPosDraft())
    toast.success("Bill held for later")
  }

  const resumeBill = (bill: HeldBill) => {
    if (draft.cart.length && !window.confirm("Replace the current bill with this held bill?")) return
    setDraft(bill.draft)
    setHeldBills((current) => current.filter((item) => item.id !== bill.id))
    setHeldOpen(false)
    setStage("sale")
    toast.success("Held bill resumed")
  }

  const startPayment = () => {
    if (!draft.cart.length) return toast.error("Add products to the bill first")
    setDraft((current) => ({
      ...current,
      amountReceived: current.paymentMethod === "Cash" ? Math.ceil(totals.total) : totals.total,
      splitCash: current.paymentMethod === "Split" ? current.splitCash : 0,
      splitDigital: current.paymentMethod === "Split" ? Math.max(0, totals.total - current.splitCash) : 0,
    }))
    setStage("payment")
  }

  const completeSale = () => {
    if (draft.paymentMethod === "Cash" && draft.amountReceived + 0.005 < totals.total) return toast.error("Amount received is lower than the bill total")
    if (draft.paymentMethod === "Split" && draft.splitCash + draft.splitDigital + 0.005 < totals.total) return toast.error("Split payments do not cover the bill total")
    const completed: PosReceipt = { id: createPosBillNumber(), createdAt: new Date().toISOString(), shop: { ...shop }, products: products.map((product) => ({ ...product })), draft: { ...draft, cart: draft.cart.map((line) => ({ ...line })) } }
    setReceipt(completed)
    setStage("receipt")
    try {
      const previous = safeStoredArray<PosReceipt>(RECEIPTS_KEY, [])
      localStorage.setItem(RECEIPTS_KEY, JSON.stringify([completed, ...previous].slice(0, 50)))
    } catch { /* Receipt still remains available in the current session. */ }
    toast.success("Sale completed")
  }

  const downloadReceipt = async (print = false) => {
    if (!receipt) return
    const printWindow = print ? window.open("", "_blank") : null
    if (print && !printWindow) return toast.error("Allow pop-ups to print the receipt")
    setBusy(true)
    try {
      const bytes = await buildReceiptPdf(receipt)
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" })
      if (print) {
        const url = URL.createObjectURL(blob)
        printWindow!.location.href = url
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      } else {
        downloadBlob(blob, `${receipt.id}.pdf`)
        toast.success("Receipt PDF downloaded")
      }
    } catch {
      printWindow?.close()
      toast.error("Could not create the receipt PDF")
    } finally {
      setBusy(false)
    }
  }

  const shareReceipt = async () => {
    if (!receipt) return
    const receiptTotals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
    const text = receiptText(receipt, receiptTotals)
    try {
      if (navigator.share) await navigator.share({ title: `Receipt ${receipt.id}`, text })
      else { await navigator.clipboard.writeText(text); toast.success("Receipt copied to clipboard") }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return
      toast.error("Could not share this receipt")
    }
  }

  return (
    <div className="pos-billing-workspace min-h-full px-2 pb-2 pt-10 font-sans md:pr-3 md:pb-3 md:pl-0 md:pt-10">
      <div className="mx-auto isolate overflow-hidden">
        <header className="relative z-20 flex min-h-11 items-center justify-between gap-4 border-b border-black/10 px-4 dark:border-white/[0.07]">
          <button type="button" className="group flex min-w-0 items-center gap-2 text-left" onClick={() => setSettingsOpen(true)} aria-label="Edit shop details">
            <PiStorefront className="size-4 shrink-0 text-muted-foreground transition-colors duration-75 group-hover:text-foreground" aria-hidden="true" />
            <span className="truncate text-xs font-semibold text-foreground">{shop.name}</span>
            <span className="hidden text-[9px] font-medium tracking-[0.14em] text-muted-foreground uppercase sm:inline">POS</span>
          </button>
          <div className="flex items-center gap-1">
            <div className="mr-1 hidden items-center gap-1 sm:flex" aria-label="Checkout progress">
              {(["sale", "payment", "receipt"] as PosStage[]).map((item, index) => <span key={item} className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-[10px] font-medium capitalize transition-colors duration-75 ${stage === item ? "text-foreground" : "text-muted-foreground/65"}`}><span className={`size-1 rounded-full ${stage === item ? "bg-foreground" : "bg-border"}`} />{index + 1}. {item}</span>)}
            </div>
            <span className="mx-1 hidden h-4 w-px bg-border/80 sm:block" aria-hidden="true" />
            <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[10px] font-medium text-muted-foreground outline-none transition-[background-color,color,transform] duration-75 hover:bg-foreground/[0.055] hover:text-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-foreground/15 dark:hover:bg-white/[0.06]" onClick={() => setHeldOpen(true)}><PiClockCounterClockwise className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Held{heldBills.length ? ` ${heldBills.length}` : ""}</span></button>
            <button type="button" className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-[background-color,color,transform] duration-75 hover:bg-foreground/[0.055] hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-foreground/15 dark:hover:bg-white/[0.06]" onClick={() => setSettingsOpen(true)} aria-label="Shop settings"><PiGearSix className="size-3.5" aria-hidden="true" /></button>
          </div>
        </header>

        {stage === "receipt" && receipt ? (
          <ReceiptScreen receipt={receipt} busy={busy} onNewBill={() => resetSale(false)} onDownload={() => void downloadReceipt()} onPrint={() => void downloadReceipt(true)} onShare={() => void shareReceipt()} />
        ) : (
          <div className="grid lg:h-[calc(100svh-8.25rem)] lg:grid-cols-[minmax(480px,1fr)_380px] xl:grid-cols-[minmax(540px,1fr)_410px]">
            <main className="min-h-0 min-w-0 overflow-y-auto border-r border-black/12 bg-white/10 px-4 py-5 dark:border-white/[0.07] dark:bg-transparent md:px-6 md:py-6">
              {stage === "sale" ? (
                <ProductBrowser shop={shop} products={visibleProducts} categories={categories} category={category} query={query} searchRef={searchRef} onQuery={setQuery} onCategory={setCategory} onAdd={addProduct} onEdit={setProductEditor} onOpenSettings={() => setSettingsOpen(true)} />
              ) : (
                <OrderReview draft={draft} shop={shop} totals={totals} onBack={() => setStage("sale")} />
              )}
            </main>
            <aside className="flex min-h-0 min-w-0 flex-col bg-neutral-100/55 dark:bg-white/[0.018]">
              {stage === "sale" ? (
                <CartPanel draft={draft} products={products} shop={shop} totals={totals} onDraft={setDraft} onShop={setShop} onUpdateLine={updateLine} onRemoveLine={removeLine} onHold={holdBill} onReset={() => resetSale()} onCharge={startPayment} />
              ) : (
                <PaymentPanel draft={draft} totals={totals} onDraft={setDraft} onBack={() => setStage("sale")} onComplete={completeSale} />
              )}
            </aside>
          </div>
        )}
      </div>

      {settingsOpen ? <ShopSettings shop={shop} onChange={setShop} onClose={() => setSettingsOpen(false)} /> : null}
      {productEditor ? <ProductEditor product={productEditor === "new" ? null : productEditor} onClose={() => setProductEditor(null)} onSave={(product) => { setProducts((current) => current.some((item) => item.id === product.id) ? current.map((item) => item.id === product.id ? product : item) : [...current, product]); setProductEditor(null); toast.success(productEditor === "new" ? "Product added" : "Product updated") }} onDelete={productEditor === "new" ? undefined : (id) => { setProducts((current) => current.filter((product) => product.id !== id)); removeLine(id); setProductEditor(null); toast.success("Product removed") }} /> : null}
      {heldOpen ? <HeldBills bills={heldBills} products={products} shop={shop} onClose={() => setHeldOpen(false)} onResume={resumeBill} onDelete={(id) => setHeldBills((current) => current.filter((bill) => bill.id !== id))} /> : null}
    </div>
  )
}

function ProductBrowser({ shop, products, categories, category, query, searchRef, onQuery, onCategory, onAdd, onEdit, onOpenSettings }: { shop: PosShop; products: PosProduct[]; categories: string[]; category: string; query: string; searchRef: React.RefObject<HTMLInputElement | null>; onQuery: (value: string) => void; onCategory: (value: string) => void; onAdd: (id: string) => void; onEdit: (product: PosProduct | "new") => void; onOpenSettings: () => void }) {
  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5 flex items-start justify-between gap-4">
        <button type="button" className="group text-left" onClick={onOpenSettings}><span className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">{shop.name}<PiPencilSimple className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" /></span><span className="mt-0.5 block text-[11px] text-muted-foreground">Tap the name to customize your shop</span></button>
        <PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 items-center justify-center gap-2 px-3" roundedClassName="rounded-lg" onClick={() => onEdit("new")}><PiPlus className="size-3.5" aria-hidden="true" /> Add product</PixelSoftPillButton>
      </div>
      <label className="relative block"><PiMagnifyingGlass className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input ref={searchRef} type="search" className={`${fieldClass} h-11 pl-10 pr-16`} placeholder="Search products, barcode or HSN…" value={query} onChange={(event) => onQuery(event.target.value)} /><kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[9px] text-muted-foreground">⌘ K</kbd></label>
      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        {categories.map((item) => <button type="button" key={item} className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-[background-color,color,border-color,transform] duration-100 active:scale-[0.98] ${category === item ? "border-foreground bg-foreground text-background" : "border-border/70 bg-background/55 text-muted-foreground hover:border-foreground/20 hover:bg-muted/60 hover:text-foreground dark:border-white/10"}`} onClick={() => onCategory(item)}>{item}</button>)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
        {products.map((product) => (
          <article key={product.id} className="group relative min-h-28 overflow-hidden rounded-xl border border-black/10 bg-white/55 transition-[border-color,background-color,transform] duration-100 hover:border-black/20 hover:bg-white/80 active:scale-[0.99] dark:border-white/[0.08] dark:bg-white/[0.035] dark:hover:border-white/[0.16] dark:hover:bg-white/[0.055]">
            <button type="button" className="flex h-full w-full flex-col items-start p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/25" onClick={() => onAdd(product.id)}>
              <span className="line-clamp-2 pr-6 text-sm font-semibold leading-4 text-foreground">{product.name}</span>
              <span className="mt-2 text-sm font-semibold text-foreground">{formatPosMoney(product.price)}</span>
              <span className="mt-auto pt-2 text-[9px] text-muted-foreground">GST {product.gstRate}% · {product.stock === null ? "Stock not tracked" : `${product.stock} in stock`}</span>
            </button>
            <button type="button" className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-lg text-muted-foreground opacity-0 transition-[opacity,background-color,color] group-hover:opacity-100 hover:bg-muted hover:text-foreground focus:opacity-100" onClick={() => onEdit(product)} aria-label={`Edit ${product.name}`}><PiPencilSimple className="size-3.5" aria-hidden="true" /></button>
          </article>
        ))}
        <button type="button" className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-xs text-muted-foreground transition-[border-color,background-color,color,transform] duration-100 hover:border-foreground/25 hover:bg-muted/35 hover:text-foreground active:scale-[0.99] dark:border-white/12" onClick={() => onEdit("new")}><span className="flex size-8 items-center justify-center rounded-full bg-muted"><PiPlus className="size-4" aria-hidden="true" /></span>Add product</button>
      </div>
      {!products.length ? <div className="py-20 text-center"><PiBarcode className="mx-auto size-8 text-muted-foreground/45" /><p className="mt-3 text-sm font-medium text-foreground">No products found</p><p className="mt-1 text-xs text-muted-foreground">Try another search or add a new product.</p></div> : null}
    </div>
  )
}

function CartPanel({ draft, products, shop, totals, onDraft, onShop, onUpdateLine, onRemoveLine, onHold, onReset, onCharge }: { draft: PosDraft; products: PosProduct[]; shop: PosShop; totals: PosTotals; onDraft: React.Dispatch<React.SetStateAction<PosDraft>>; onShop: React.Dispatch<React.SetStateAction<PosShop>>; onUpdateLine: (id: string, patch: Partial<PosCartLine>) => void; onRemoveLine: (id: string) => void; onHold: () => void; onReset: () => void; onCharge: () => void }) {
  const [view, setView] = useState<"bill" | "preview">("preview")
  const productMap = new Map(products.map((product) => [product.id, product]))
  return (
    <>
      <div className="shrink-0 border-b border-border/70 px-4 py-4">
        <div className="flex items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">{view === "preview" ? "Live receipt" : "Current bill"}{view === "preview" ? <span className="rounded-full bg-foreground px-1.5 py-0.5 text-[8px] font-semibold tracking-wide text-background">LIVE</span> : null}</h2><p className="mt-0.5 text-[10px] text-muted-foreground">{totals.itemCount ? `${totals.itemCount} item${totals.itemCount === 1 ? "" : "s"} · updates automatically` : "Ready for your first item"}</p></div><div className="flex gap-1.5"><button type="button" className={quietIconButton} onClick={onHold} aria-label="Hold bill"><PiPause aria-hidden="true" /></button><button type="button" className={quietIconButton} onClick={onReset} aria-label="Reset bill"><PiArrowCounterClockwise aria-hidden="true" /></button></div></div>
        <div className="mt-3 grid grid-cols-2 gap-2"><input className={compactFieldClass} placeholder="Customer name" value={draft.customerName} onChange={(event) => onDraft((current) => ({ ...current, customerName: event.target.value }))} /><input className={compactFieldClass} inputMode="tel" placeholder="Phone" value={draft.customerPhone} onChange={(event) => onDraft((current) => ({ ...current, customerPhone: event.target.value }))} /><input className={compactFieldClass} placeholder="Order ref / no." value={draft.orderReference} onChange={(event) => onDraft((current) => ({ ...current, orderReference: event.target.value }))} /><PaymentMethodSelect value={draft.paymentMethod} onChange={(paymentMethod) => onDraft((current) => ({ ...current, paymentMethod }))} /></div>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-background/45 p-0.5 dark:border-white/10">
          <button type="button" className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-[10px] font-medium transition-[background-color,color,box-shadow] duration-100 ${view === "bill" ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`} onClick={() => setView("bill")}><PiShoppingCartSimple className="size-3" aria-hidden="true" /> Bill</button>
          <button type="button" className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-[10px] font-medium transition-[background-color,color,box-shadow] duration-100 ${view === "preview" ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`} onClick={() => setView("preview")}><PiReceipt className="size-3" aria-hidden="true" /> Live preview</button>
        </div>
      </div>
      {view === "bill" ? <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 [scrollbar-width:thin]">
          {!draft.cart.length ? <div className="flex h-full min-h-52 flex-col items-center justify-center text-center"><span className="flex size-12 items-center justify-center rounded-2xl border border-dashed border-border text-muted-foreground/55"><PiShoppingCartSimple className="size-6" /></span><p className="mt-3 text-xs font-medium text-foreground">Your bill is empty</p><p className="mt-1 max-w-48 text-[10px] leading-4 text-muted-foreground">Tap any product to add it here. Everything stays on this device.</p></div> : null}
          <div className="divide-y divide-border/60">
            {draft.cart.map((line) => {
              const sourceProduct = productMap.get(line.productId)
              if (!sourceProduct) return null
              const calculated = totals.lines.find((item) => item.product.id === line.productId)
              const product = calculated?.product ?? sourceProduct
              return <div key={line.productId} className="py-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{product.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{formatPosMoney(product.price)} · GST {product.gstRate}%</p></div><p className="shrink-0 text-xs font-semibold text-foreground">{formatPosMoney(calculated?.total || 0)}</p></div><div className="mt-2 flex items-center justify-between gap-2"><div className="flex items-center rounded-lg border border-border/70 bg-background"><button type="button" className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground" onClick={() => line.quantity <= 1 ? onRemoveLine(line.productId) : onUpdateLine(line.productId, { quantity: line.quantity - 1 })}><PiMinus className="size-3" /></button><span className="min-w-7 text-center text-[11px] font-semibold">{line.quantity}</span><button type="button" className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground" onClick={() => onUpdateLine(line.productId, { quantity: product.stock === null ? line.quantity + 1 : Math.min(product.stock, line.quantity + 1) })}><PiPlus className="size-3" /></button></div><label className="flex items-center gap-1.5 text-[10px] text-muted-foreground">Discount <span className="relative"><input className="h-7 w-14 rounded-lg border border-border/70 bg-background pr-5 pl-2 text-right text-[11px] text-foreground outline-none focus:border-foreground/35" inputMode="decimal" value={line.discount || ""} placeholder="0" onChange={(event) => onUpdateLine(line.productId, { discount: clampNumber(event.target.value, 0, 100) })} /><span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2">%</span></span></label><button type="button" className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onRemoveLine(line.productId)} aria-label={`Remove ${product.name}`}><PiTrash className="size-3.5" /></button></div></div>
            })}
          </div>
        </div> : <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-200/65 px-4 py-5 [scrollbar-width:thin] dark:bg-black/15"><div className="mb-3 flex items-center justify-between text-[9px] text-muted-foreground"><span>Editable receipt</span><span>Click any highlighted value</span></div><EditableReceiptPaper draft={draft} shop={shop} totals={totals} onDraft={onDraft} onShop={onShop} onUpdateLine={onUpdateLine} onRemoveLine={onRemoveLine} /></div>}
      <div className="shrink-0 border-t border-border/70 bg-background/80 px-4 py-4 backdrop-blur-xl dark:bg-background/70">
        <label className="mb-3 flex items-center justify-between gap-3 text-xs text-muted-foreground"><span>Bill discount</span><span className="relative"><input className="h-8 w-20 rounded-lg border border-border/70 bg-background pr-6 pl-2 text-right text-xs text-foreground outline-none focus:border-foreground/35" inputMode="decimal" value={draft.billDiscount || ""} placeholder="0" onChange={(event) => onDraft((current) => ({ ...current, billDiscount: clampNumber(event.target.value, 0, 100) }))} /><span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">%</span></span></label>
        <SummaryRows totals={totals} />
        <SoftPillButton type="button" variant="primary" className="mt-4 w-full text-sm font-semibold disabled:pointer-events-none disabled:opacity-45" contentClassName="flex h-11 items-center justify-center gap-2 px-4" roundedClassName="rounded-xl" onClick={onCharge} disabled={!draft.cart.length}><PiWallet className="size-4" aria-hidden="true" /> {draft.cart.length ? `Charge ${formatPosMoney(totals.total)}` : "Add products to bill"}</SoftPillButton>
      </div>
    </>
  )
}

function SummaryRows({ totals }: { totals: PosTotals }) {
  return <div className="space-y-2 text-xs"><div className="flex justify-between text-muted-foreground"><span>Taxable value</span><span>{formatPosMoney(totals.taxable)}</span></div><div className="flex justify-between text-muted-foreground"><span>GST</span><span>{formatPosMoney(totals.tax)}</span></div>{totals.discount > 0.004 ? <div className="flex justify-between text-muted-foreground"><span>Discount</span><span>−{formatPosMoney(totals.discount)}</span></div> : null}<div className="flex justify-between border-t border-border/70 pt-3 text-sm font-semibold text-foreground"><span>Total</span><span>{formatPosMoney(totals.total)}</span></div></div>
}

function OrderReview({ draft, shop, totals, onBack }: { draft: PosDraft; shop: PosShop; totals: PosTotals; onBack: () => void }) {
  return <div className="mx-auto max-w-3xl"><button type="button" className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={onBack}><PiArrowLeft /> Back to products</button><div className="flex items-end justify-between gap-5 border-b border-border/70 pb-5"><div><p className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">Order review</p><h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">Ready to collect payment</h2><p className="mt-2 text-xs text-muted-foreground">{totals.itemCount} item{totals.itemCount === 1 ? "" : "s"} · {shop.pricesIncludeGst ? "Prices include GST" : "GST added at checkout"}</p></div><p className="text-2xl font-semibold tracking-tight text-foreground">{formatPosMoney(totals.total)}</p></div><div className="divide-y divide-border/60">{totals.lines.map((line) => <div key={line.product.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-5 py-4"><div><p className="text-sm font-medium text-foreground">{line.product.name}</p><p className="mt-1 text-[10px] text-muted-foreground">HSN {line.product.hsn || "—"} · GST {line.product.gstRate}%</p></div><span className="text-xs text-muted-foreground">× {line.quantity}</span><span className="min-w-24 text-right text-sm font-semibold text-foreground">{formatPosMoney(line.total)}</span></div>)}</div><div className="ml-auto mt-5 max-w-sm border-t border-border/70 pt-5"><SummaryRows totals={totals} /></div>{draft.customerName || draft.orderReference ? <div className="mt-8 border-t border-border/70 pt-5"><p className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Customer</p><p className="mt-2 text-sm font-medium text-foreground">{draft.customerName || "Walk-in customer"}</p><p className="mt-1 text-xs text-muted-foreground">{[draft.customerPhone, draft.orderReference].filter(Boolean).join(" · ")}</p></div> : null}</div>
}

const paymentOptions: Array<{ value: PosPaymentMethod; label: string; hint: string; icon: typeof PiMoney }> = [
  { value: "Cash", label: "Cash", hint: "Track change due", icon: PiMoney },
  { value: "UPI", label: "UPI", hint: "Instant digital payment", icon: PiBank },
  { value: "Card", label: "Card", hint: "Credit or debit card", icon: PiCreditCard },
  { value: "Split", label: "Split", hint: "Multiple payment types", icon: PiWallet },
]

function PaymentMethodSelect({ value, onChange, receipt = false }: { value: PosPaymentMethod; onChange: (value: PosPaymentMethod) => void; receipt?: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = paymentOptions.find((option) => option.value === value) ?? paymentOptions[0]
  const SelectedIcon = selected.icon

  useEffect(() => {
    if (!open) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", closeOnOutsideClick)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        className={receipt
          ? "group flex h-7 w-full items-center justify-end gap-1.5 rounded-md border border-transparent bg-transparent px-1.5 text-right text-[10px] font-bold text-zinc-800 outline-none transition-[border-color,background-color,box-shadow] duration-100 hover:border-zinc-200 hover:bg-zinc-50 focus-visible:border-zinc-400 focus-visible:ring-2 focus-visible:ring-zinc-900/10"
          : `${compactFieldClass} flex items-center justify-between gap-2 text-left`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Payment method"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="flex min-w-0 items-center gap-2"><SelectedIcon className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{value}</span></span>
        <PiCaretDown className={`size-3 shrink-0 transition-transform duration-100 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? (
        <div role="listbox" aria-label="Choose payment method" className={`absolute right-0 z-50 mt-1 min-w-36 overflow-hidden rounded-xl border p-1 shadow-[0_16px_40px_rgba(0,0,0,0.2)] ${receipt ? "border-zinc-200 bg-white text-zinc-900" : "border-border bg-background text-foreground dark:border-white/15 dark:bg-[#151515]"}`}>
          {paymentOptions.map((option) => {
            const Icon = option.icon
            const active = option.value === value
            return <button type="button" role="option" aria-selected={active} key={option.value} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-medium transition-colors duration-75 ${active ? (receipt ? "bg-zinc-900 text-white" : "bg-foreground text-background") : (receipt ? "text-zinc-700 hover:bg-zinc-100" : "text-foreground hover:bg-muted dark:hover:bg-white/[0.08]")}`} onClick={() => { onChange(option.value); setOpen(false) }}><Icon className="size-3.5 shrink-0" aria-hidden="true" /><span className="flex-1">{option.label}</span>{active ? <PiCheck className="size-3.5" aria-hidden="true" /> : null}</button>
          })}
        </div>
      ) : null}
    </div>
  )
}

const receiptEditClass = "min-w-0 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-zinc-800 outline-none transition-[border-color,background-color,box-shadow] duration-100 placeholder:text-zinc-400 hover:border-zinc-200 hover:bg-zinc-50 focus:border-zinc-400 focus:bg-white focus:ring-2 focus:ring-zinc-900/10"

function EditableReceiptPaper({ draft, shop, totals, onDraft, onShop, onUpdateLine, onRemoveLine }: { draft: PosDraft; shop: PosShop; totals: PosTotals; onDraft: React.Dispatch<React.SetStateAction<PosDraft>>; onShop: React.Dispatch<React.SetStateAction<PosShop>>; onUpdateLine: (id: string, patch: Partial<PosCartLine>) => void; onRemoveLine: (id: string) => void }) {
  const patchShop = (patch: Partial<PosShop>) => onShop((current) => ({ ...current, ...patch }))
  const patchDraft = (patch: Partial<PosDraft>) => onDraft((current) => ({ ...current, ...patch }))

  return (
    <article className="mx-auto w-full max-w-[340px] bg-white px-5 py-6 font-mono text-[10px] leading-4 text-zinc-800 shadow-[0_24px_70px_rgba(0,0,0,0.18)]">
      <p className="mb-3 flex items-center justify-center gap-1.5 text-[8px] font-medium tracking-wide text-zinc-400"><PiPencilSimple className="size-2.5" aria-hidden="true" /> CLICK ANY VALUE TO EDIT</p>
      <header className="text-center">
        <input aria-label="Shop name on receipt" className={`${receiptEditClass} w-full text-center text-base font-bold tracking-[0.18em] uppercase`} value={shop.name} placeholder="Shop name" onChange={(event) => patchShop({ name: event.target.value })} />
        <input aria-label="Shop tagline on receipt" className={`${receiptEditClass} mt-0.5 w-full text-center text-[9px] text-zinc-500`} value={shop.tagline} placeholder="Add a tagline" onChange={(event) => patchShop({ tagline: event.target.value })} />
        <textarea aria-label="Shop address on receipt" rows={1} className={`${receiptEditClass} mt-1.5 w-full resize-none overflow-hidden text-center text-[9px] text-zinc-600 [field-sizing:content]`} value={shop.address} placeholder="Shop address" onChange={(event) => patchShop({ address: event.target.value })} />
        <div className="mt-0.5 flex items-center justify-center gap-1 text-[9px] text-zinc-600"><span>Ph:</span><input aria-label="Shop phone on receipt" className={`${receiptEditClass} w-32 text-center`} value={shop.phone} placeholder="Phone" onChange={(event) => patchShop({ phone: event.target.value })} /></div>
        <div className="flex items-center justify-center gap-1 text-[9px] text-zinc-600"><span>GSTIN:</span><input aria-label="Shop GSTIN on receipt" className={`${receiptEditClass} w-32 text-center uppercase`} maxLength={15} value={shop.gstin} placeholder="Add GSTIN" onChange={(event) => patchShop({ gstin: event.target.value.toUpperCase() })} /></div>
      </header>
      <div className="my-4 border-t border-dashed border-zinc-300" />
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-0.5">
        <dt className="text-zinc-500">Bill no.</dt><dd className="text-right font-bold">LIVE PREVIEW</dd>
        <dt className="text-zinc-500">Date</dt><dd className="text-right text-zinc-500">Updates live</dd>
        <dt className="text-zinc-500">Customer</dt><dd><input aria-label="Customer name on receipt" className={`${receiptEditClass} w-full text-right font-bold`} value={draft.customerName} placeholder="Add customer" onChange={(event) => patchDraft({ customerName: event.target.value })} /></dd>
        <dt className="text-zinc-500">Phone</dt><dd><input aria-label="Customer phone on receipt" className={`${receiptEditClass} w-full text-right`} inputMode="tel" value={draft.customerPhone} placeholder="Add phone" onChange={(event) => patchDraft({ customerPhone: event.target.value })} /></dd>
        <dt className="text-zinc-500">Reference</dt><dd><input aria-label="Order reference on receipt" className={`${receiptEditClass} w-full text-right`} value={draft.orderReference} placeholder="Add reference" onChange={(event) => patchDraft({ orderReference: event.target.value })} /></dd>
      </dl>
      <div className="my-4 border-t border-dashed border-zinc-300" />
      <div className="grid grid-cols-[minmax(0,1fr)_34px_68px] gap-2 border-b border-zinc-300 pb-2 text-[9px] font-bold"><span>ITEM</span><span className="text-right">QTY</span><span className="text-right">AMT</span></div>
      {!totals.lines.length ? <div className="py-8 text-center text-[9px] leading-4 text-zinc-400"><PiShoppingCartSimple className="mx-auto mb-2 size-5" aria-hidden="true" />Tap a product to start the receipt.</div> : null}
      <div className="divide-y divide-zinc-100">
        {totals.lines.map((line) => {
          const cartLine = draft.cart.find((item) => item.productId === line.product.id)
          if (!cartLine) return null
          return (
            <div key={line.product.id} className="group py-2.5">
              <div className="grid grid-cols-[minmax(0,1fr)_34px_68px] items-start gap-2">
                <input aria-label={`Item name for ${line.product.name}`} className={`${receiptEditClass} w-full font-bold`} value={line.product.name} onChange={(event) => onUpdateLine(line.product.id, { nameOverride: event.target.value })} />
                <input aria-label={`Quantity for ${line.product.name}`} className={`${receiptEditClass} w-full text-right font-bold`} type="number" min={1} value={cartLine.quantity} onChange={(event) => onUpdateLine(line.product.id, { quantity: clampNumber(event.target.value, 1) })} />
                <span className="pt-1 text-right font-bold">{line.total.toFixed(2)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[8px] text-zinc-500">
                <span>₹</span><input aria-label={`Unit price for ${line.product.name}`} className={`${receiptEditClass} w-14 px-1 text-right`} type="number" min={0} step="0.01" value={line.product.price} onChange={(event) => onUpdateLine(line.product.id, { unitPrice: clampNumber(event.target.value) })} />
                <span>GST</span><input aria-label={`GST rate for ${line.product.name}`} className={`${receiptEditClass} w-9 px-1 text-right`} type="number" min={0} max={100} value={line.product.gstRate} onChange={(event) => onUpdateLine(line.product.id, { gstRateOverride: clampNumber(event.target.value, 0, 100) })} /><span>%</span>
                <span>HSN</span><input aria-label={`HSN for ${line.product.name}`} className={`${receiptEditClass} w-12 px-1`} value={line.product.hsn} placeholder="—" onChange={(event) => onUpdateLine(line.product.id, { hsnOverride: event.target.value })} />
                <span>OFF</span><input aria-label={`Discount for ${line.product.name}`} className={`${receiptEditClass} w-9 px-1 text-right`} type="number" min={0} max={100} value={cartLine.discount} onChange={(event) => onUpdateLine(line.product.id, { discount: clampNumber(event.target.value, 0, 100) })} /><span>%</span>
                <button type="button" className="ml-auto flex size-6 items-center justify-center rounded-md text-zinc-400 opacity-60 hover:bg-zinc-100 hover:text-zinc-900 group-hover:opacity-100" onClick={() => onRemoveLine(line.product.id)} aria-label={`Remove ${line.product.name}`}><PiTrash className="size-3" /></button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="my-4 border-t border-dashed border-zinc-300" />
      <div className="ml-auto w-52 space-y-1.5"><div className="flex justify-between text-zinc-500"><span>Taxable</span><span>{totals.taxable.toFixed(2)}</span></div><div className="flex justify-between text-zinc-500"><span>GST</span><span>{totals.tax.toFixed(2)}</span></div>{totals.discount > 0.004 ? <div className="flex justify-between text-zinc-500"><span>Discount</span><span>−{totals.discount.toFixed(2)}</span></div> : null}<div className="flex justify-between border-t border-zinc-300 pt-2 text-sm font-bold"><span>TOTAL</span><span>{formatPosMoney(totals.total)}</span></div></div>
      <div className="mt-5 grid grid-cols-[1fr_130px] items-center border-y border-dashed border-zinc-300 py-1.5"><span className="text-zinc-500">Paid via</span><PaymentMethodSelect value={draft.paymentMethod} receipt onChange={(paymentMethod) => patchDraft({ paymentMethod })} /></div>
      <footer className="mt-4 text-center"><input aria-label="Receipt footer" className={`${receiptEditClass} w-full text-center font-bold`} value={shop.footer} placeholder="Add a thank-you note" onChange={(event) => patchShop({ footer: event.target.value })} /><p className="mt-2 text-[8px] text-zinc-400">Generated locally by Hell Yeah PDF</p></footer>
    </article>
  )
}

function PaymentPanel({ draft, totals, onDraft, onBack, onComplete }: { draft: PosDraft; totals: PosTotals; onDraft: React.Dispatch<React.SetStateAction<PosDraft>>; onBack: () => void; onComplete: () => void }) {
  const change = Math.max(0, draft.amountReceived - totals.total)
  const splitRemaining = Math.max(0, totals.total - draft.splitCash - draft.splitDigital)
  return <div className="flex min-h-0 flex-1 flex-col"><div className="border-b border-border/70 px-5 py-5"><button type="button" className="mb-4 inline-flex items-center gap-2 text-[11px] font-medium text-muted-foreground hover:text-foreground" onClick={onBack}><PiArrowLeft /> Back to bill</button><h2 className="text-lg font-semibold tracking-tight text-foreground">Payment</h2><p className="mt-1 text-xs text-muted-foreground">Choose how the customer is paying.</p></div><div className="min-h-0 flex-1 overflow-y-auto px-5 py-5"><div className="grid grid-cols-2 gap-2">{paymentOptions.map((option) => { const Icon = option.icon; const selected = draft.paymentMethod === option.value; return <button type="button" key={option.value} className={`rounded-xl border p-3 text-left transition-[border-color,background-color,transform] duration-100 active:scale-[0.98] ${selected ? "border-foreground bg-foreground text-background" : "border-border/80 bg-background/50 text-foreground hover:border-foreground/20 hover:bg-muted/50 dark:border-white/10"}`} onClick={() => onDraft((current) => ({ ...current, paymentMethod: option.value, amountReceived: option.value === "Cash" ? Math.max(current.amountReceived, Math.ceil(totals.total)) : totals.total, splitCash: option.value === "Split" ? current.splitCash : 0, splitDigital: option.value === "Split" ? Math.max(0, totals.total - current.splitCash) : 0 }))}><span className="flex items-center justify-between"><Icon className="size-4" /><span className={`flex size-4 items-center justify-center rounded-full border ${selected ? "border-background/35 bg-background/15" : "border-border"}`}>{selected ? <PiCheck className="size-2.5" /> : null}</span></span><span className="mt-3 block text-xs font-semibold">{option.label}</span><span className={`mt-1 block text-[9px] ${selected ? "opacity-65" : "text-muted-foreground"}`}>{option.hint}</span></button> })}</div>{draft.paymentMethod === "Cash" ? <div className="mt-6 space-y-4"><Field label="Amount received"><input className={`${fieldClass} text-lg font-semibold`} type="number" min={0} step="0.01" value={draft.amountReceived || ""} onChange={(event) => onDraft((current) => ({ ...current, amountReceived: clampNumber(event.target.value) }))} /></Field><div className="flex items-center justify-between border-y border-border/70 py-4"><span className="text-xs text-muted-foreground">Change due</span><span className="text-lg font-semibold text-foreground">{formatPosMoney(change)}</span></div><div className="flex flex-wrap gap-1.5">{[totals.total, Math.ceil(totals.total / 100) * 100, Math.ceil(totals.total / 500) * 500].filter((value, index, values) => values.findIndex((item) => Math.abs(item - value) < 0.01) === index).map((value) => <button type="button" key={value} className="rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-[10px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onDraft((current) => ({ ...current, amountReceived: value }))}>{formatPosMoney(value)}</button>)}</div></div> : draft.paymentMethod === "Split" ? <div className="mt-6 space-y-4"><div className="grid grid-cols-2 gap-3"><Field label="Cash"><input className={fieldClass} type="number" min={0} step="0.01" value={draft.splitCash || ""} onChange={(event) => { const cash = clampNumber(event.target.value); onDraft((current) => ({ ...current, splitCash: cash, splitDigital: Math.max(0, totals.total - cash) })) }} /></Field><Field label="UPI / card"><input className={fieldClass} type="number" min={0} step="0.01" value={draft.splitDigital || ""} onChange={(event) => onDraft((current) => ({ ...current, splitDigital: clampNumber(event.target.value) }))} /></Field></div><div className="flex items-center justify-between border-y border-border/70 py-4"><span className="text-xs text-muted-foreground">Remaining</span><span className="text-lg font-semibold text-foreground">{formatPosMoney(splitRemaining)}</span></div></div> : <div className="mt-6 border-y border-border/70 py-4"><p className="text-xs font-medium text-foreground">{draft.paymentMethod} confirmation</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Confirm the payment on your terminal or payment app, then complete the sale here.</p></div>}</div><div className="shrink-0 border-t border-border/70 bg-background/80 px-5 py-4 backdrop-blur-xl"><div className="mb-4 flex items-center justify-between"><span className="text-xs text-muted-foreground">Amount due</span><span className="text-xl font-semibold tracking-tight text-foreground">{formatPosMoney(totals.total)}</span></div><SoftPillButton type="button" variant="primary" className="w-full text-sm font-semibold" contentClassName="flex h-11 items-center justify-center gap-2 px-4" roundedClassName="rounded-xl" onClick={onComplete}><PiCheck className="size-4" /> Complete sale</SoftPillButton></div></div>
}

function ReceiptPaper({ receipt, compact = false }: { receipt: PosReceipt; compact?: boolean }) {
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  return <article className={`mx-auto w-full bg-white font-mono text-[10px] leading-4 text-zinc-800 shadow-[0_24px_70px_rgba(0,0,0,0.16)] ${compact ? "max-w-[330px] px-5 py-6" : "max-w-[390px] px-7 py-8"}`}><header className="text-center"><h2 className="text-base font-bold tracking-[0.18em]">{receipt.shop.name.toUpperCase()}</h2><p className="mt-1 text-[9px] text-zinc-500">{receipt.shop.tagline}</p><p className="mt-2 text-[9px] text-zinc-600">{receipt.shop.address}</p><p className="text-[9px] text-zinc-600">Ph: {receipt.shop.phone}</p>{receipt.shop.gstin ? <p className="text-[9px] text-zinc-600">GSTIN: {receipt.shop.gstin}</p> : null}</header><div className="my-5 border-t border-dashed border-zinc-300" /><dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1"><dt className="text-zinc-500">Bill no.</dt><dd className="text-right font-bold">{receipt.id}</dd><dt className="text-zinc-500">Date</dt><dd className="text-right">{compact ? "Updates live" : new Date(receipt.createdAt).toLocaleString("en-IN")}</dd>{receipt.draft.customerName ? <><dt className="text-zinc-500">Customer</dt><dd className="text-right font-bold">{receipt.draft.customerName}</dd></> : null}{receipt.draft.orderReference ? <><dt className="text-zinc-500">Reference</dt><dd className="text-right">{receipt.draft.orderReference}</dd></> : null}</dl><div className="my-5 border-t border-dashed border-zinc-300" /><div className="grid grid-cols-[minmax(0,1fr)_30px_64px] gap-2 border-b border-zinc-300 pb-2 text-[9px] font-bold"><span>ITEM</span><span className="text-right">QTY</span><span className="text-right">AMT</span></div><div className="divide-y divide-zinc-100">{totals.lines.map((line) => <div key={line.product.id} className="grid grid-cols-[minmax(0,1fr)_30px_64px] gap-2 py-2.5"><div><p className="font-bold">{line.product.name}</p><p className="text-[8px] text-zinc-500">GST {line.product.gstRate}% · HSN {line.product.hsn || "—"}</p></div><span className="text-right">{line.quantity}</span><span className="text-right font-bold">{line.total.toFixed(2)}</span></div>)}</div><div className="my-4 border-t border-dashed border-zinc-300" /><div className="ml-auto w-52 space-y-1.5"><div className="flex justify-between text-zinc-500"><span>Taxable</span><span>{totals.taxable.toFixed(2)}</span></div><div className="flex justify-between text-zinc-500"><span>GST</span><span>{totals.tax.toFixed(2)}</span></div>{totals.discount > 0.004 ? <div className="flex justify-between text-zinc-500"><span>Discount</span><span>−{totals.discount.toFixed(2)}</span></div> : null}<div className="flex justify-between border-t border-zinc-300 pt-2 text-sm font-bold"><span>TOTAL</span><span>{formatPosMoney(totals.total)}</span></div></div><div className="mt-5 flex justify-between border-y border-dashed border-zinc-300 py-2"><span className="text-zinc-500">Paid via</span><span className="font-bold">{receipt.draft.paymentMethod}</span></div><footer className="mt-5 text-center"><p className="font-bold">{receipt.shop.footer}</p><p className="mt-2 text-[8px] text-zinc-400">Generated locally by Hell Yeah PDF</p></footer></article>
}

function ReceiptScreen({ receipt, busy, onNewBill, onDownload, onPrint, onShare }: { receipt: PosReceipt; busy: boolean; onNewBill: () => void; onDownload: () => void; onPrint: () => void; onShare: () => void }) {
  const totals = calculatePosBill(receipt.draft, receipt.products, receipt.shop.pricesIncludeGst)
  return <div className="min-h-[calc(100svh-8.25rem)] overflow-y-auto bg-neutral-200/55 px-4 py-7 dark:bg-white/[0.018] md:px-7"><div className="mx-auto max-w-4xl"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-xl bg-foreground text-background"><PiCheck className="size-4" /></span><div><p className="text-sm font-semibold text-foreground">Bill generated</p><p className="text-[10px] text-muted-foreground">{receipt.id} · {formatPosMoney(totals.total)}</p></div></div><div className="flex flex-wrap gap-2"><PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 items-center justify-center gap-2 px-3" roundedClassName="rounded-lg" onClick={onShare}><PiShareNetwork className="size-3.5" /> Share</PixelSoftPillButton><PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 items-center justify-center gap-2 px-3" roundedClassName="rounded-lg" onClick={onPrint}><PiPrinter className="size-3.5" /> Print</PixelSoftPillButton><SoftPillButton type="button" variant="primary" className="text-[11px] font-semibold disabled:opacity-45" contentClassName="flex h-8 items-center justify-center gap-2 px-3" roundedClassName="rounded-lg" onClick={onDownload} disabled={busy}><PiDownloadSimple className="size-3.5" /> {busy ? "Preparing…" : "Download"}</SoftPillButton><PixelSoftPillButton type="button" className="text-[11px] font-medium" contentClassName="flex h-8 items-center justify-center gap-2 px-3" roundedClassName="rounded-lg" onClick={onNewBill}><PiPlus className="size-3.5" /> New bill</PixelSoftPillButton></div></div><ReceiptPaper receipt={receipt} /></div></div>
}

function ShopSettings({ shop, onChange, onClose }: { shop: PosShop; onChange: (shop: PosShop) => void; onClose: () => void }) {
  const [form, setForm] = useState(shop)
  return <Overlay title="Shop settings" description="Used on every new bill and receipt." onClose={onClose} footer={<div className="flex justify-end gap-2"><PixelSoftPillButton type="button" className="text-xs font-medium" contentClassName="flex h-9 items-center px-4" roundedClassName="rounded-xl" onClick={onClose}>Cancel</PixelSoftPillButton><SoftPillButton type="button" variant="primary" className="text-xs font-semibold" contentClassName="flex h-9 items-center px-4" roundedClassName="rounded-xl" onClick={() => { onChange(form); onClose(); toast.success("Shop settings saved") }}>Save settings</SoftPillButton></div>}><div className="grid gap-4 sm:grid-cols-2"><Field label="Shop name"><input className={fieldClass} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field><Field label="Tagline"><input className={fieldClass} value={form.tagline} onChange={(event) => setForm({ ...form, tagline: event.target.value })} /></Field><Field label="Phone"><input className={fieldClass} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field><Field label="GSTIN"><input className={`${fieldClass} uppercase`} maxLength={15} value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value.toUpperCase() })} /></Field><Field label="Address"><textarea className={`${fieldClass} h-20 py-3 sm:col-span-2`} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></Field><Field label="Receipt footer"><input className={fieldClass} value={form.footer} onChange={(event) => setForm({ ...form, footer: event.target.value })} /></Field><label className="flex items-center gap-3 rounded-xl border border-border/70 px-3 py-2.5"><input type="checkbox" checked={form.pricesIncludeGst} onChange={(event) => setForm({ ...form, pricesIncludeGst: event.target.checked })} /><span><span className="block text-xs font-medium text-foreground">Prices include GST</span><span className="mt-0.5 block text-[9px] text-muted-foreground">Turn off to add GST at checkout.</span></span></label></div></Overlay>
}

function ProductEditor({ product, onClose, onSave, onDelete }: { product: PosProduct | null; onClose: () => void; onSave: (product: PosProduct) => void; onDelete?: (id: string) => void }) {
  const [form, setForm] = useState<PosProduct>(product || { id: crypto.randomUUID(), name: "", price: 0, gstRate: 18, category: "General", hsn: "", barcode: "", stock: null })
  const save = () => { if (!form.name.trim()) return toast.error("Enter a product name"); if (form.price < 0) return toast.error("Price cannot be negative"); onSave({ ...form, name: form.name.trim(), category: form.category.trim() || "General" }) }
  return <Overlay title={product ? "Edit product" : "Add product"} description="Product details remain stored on this device." onClose={onClose} footer={<div className="flex items-center justify-between gap-2">{onDelete ? <button type="button" className="inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => { if (window.confirm(`Delete ${form.name}?`)) onDelete(form.id) }}><PiTrash /> Delete</button> : <span />}<div className="flex gap-2"><PixelSoftPillButton type="button" className="text-xs font-medium" contentClassName="flex h-9 items-center px-4" roundedClassName="rounded-xl" onClick={onClose}>Cancel</PixelSoftPillButton><SoftPillButton type="button" variant="primary" className="text-xs font-semibold" contentClassName="flex h-9 items-center px-4" roundedClassName="rounded-xl" onClick={save}>Save product</SoftPillButton></div></div>}><div className="grid gap-4 sm:grid-cols-2"><Field label="Product name"><input className={fieldClass} autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field><Field label="Category"><input className={fieldClass} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></Field><Field label="Selling price"><input className={fieldClass} type="number" min={0} step="0.01" value={form.price || ""} onChange={(event) => setForm({ ...form, price: clampNumber(event.target.value) })} /></Field><Field label="GST rate"><select className={fieldClass} value={form.gstRate} onChange={(event) => setForm({ ...form, gstRate: Number(event.target.value) })}>{[0, 5, 12, 18, 28].map((rate) => <option value={rate} key={rate}>{rate}%</option>)}</select></Field><Field label="HSN / SAC"><input className={fieldClass} value={form.hsn} onChange={(event) => setForm({ ...form, hsn: event.target.value })} /></Field><Field label="Barcode"><input className={fieldClass} value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} /></Field><Field label="Stock" hint="Leave empty when stock is not tracked."><input className={fieldClass} type="number" min={0} value={form.stock ?? ""} onChange={(event) => setForm({ ...form, stock: event.target.value === "" ? null : clampNumber(event.target.value) })} /></Field></div></Overlay>
}

function HeldBills({ bills, products, shop, onClose, onResume, onDelete }: { bills: HeldBill[]; products: PosProduct[]; shop: PosShop; onClose: () => void; onResume: (bill: HeldBill) => void; onDelete: (id: string) => void }) {
  return <Overlay title="Held bills" description="Resume an unfinished sale without losing the current catalogue." onClose={onClose}>{!bills.length ? <div className="py-14 text-center"><PiPause className="mx-auto size-7 text-muted-foreground/45" /><p className="mt-3 text-sm font-medium text-foreground">No held bills</p><p className="mt-1 text-xs text-muted-foreground">Use Hold from the current bill when a customer needs more time.</p></div> : <div className="divide-y divide-border/70">{bills.map((bill) => { const totals = calculatePosBill(bill.draft, products, shop.pricesIncludeGst); return <div key={bill.id} className="flex items-center justify-between gap-4 py-3"><div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{bill.draft.customerName || "Walk-in customer"}</p><p className="mt-1 text-[10px] text-muted-foreground">{totals.itemCount} items · {formatPosMoney(totals.total)} · {new Date(bill.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p></div><div className="flex items-center gap-1.5"><button type="button" className="h-8 rounded-lg border border-border px-3 text-[11px] font-medium text-foreground hover:bg-muted" onClick={() => onResume(bill)}>Resume</button><button type="button" className={quietIconButton} onClick={() => onDelete(bill.id)} aria-label="Delete held bill"><PiTrash className="size-3.5" /></button></div></div> })}</div>}</Overlay>
}

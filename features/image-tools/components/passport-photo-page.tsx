"use client"

import * as React from "react"
import { Download, Replace, ShieldCheck, Square, SquareUser, Trash2 } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import type { PassportRequest, PassportResult } from "../lib/compose"
import { CancelledError, Composer, messageFor } from "../lib/composer"
import { formatBytes, IMAGE_ACCEPT, stemOf } from "../model/formats"
import type { Size } from "../model/geometry"
import {
  adjustFilter, CUSTOM_LIMITS, customPreset, enlargement, formatSize, headGuide, PASSPORT_MAX_ENLARGE, PASSPORT_PRESETS, presetMillimetres, presetPixels, SHEETS, tileSheet,
  type CustomSize, type PassportPreset, type SheetId, type Unit,
} from "../model/passport"
import { CENTERED, type Placement, type PlacementLimits } from "../model/placement"
import { ColorField, MoreSettings, Note, NumberField, Segmented, Slider, Toggle } from "./controls"
import { DropZone, ImageToolLayout, ProgressBar, SettingsPanel, useBlobImage } from "./image-tool-ui"
import { PlacedPhoto, ZoomControls } from "./placed-photo"

type Options = {
  preset: string
  custom: CustomSize
  brightness: number
  contrast: number
  background: string
  sheet: SheetId
  guide: boolean
}

const DEFAULTS: Options = { preset: "india", custom: { width: 35, height: 45, unit: "mm" }, brightness: 0, contrast: 0, background: "#ffffff", sheet: "4x6", guide: true }

/** The photo may shrink inside the frame (the background shows round it) or be enlarged a lot for a far-off face. */
const LIMITS: PlacementLimits = { minZoom: 0.4, maxZoom: 6, cover: false }

const BACKGROUNDS = [{ value: "#ffffff", label: "White" }, { value: "#f1f1f1", label: "Off-white" }, { value: "#dde8f3", label: "Light blue" }]

type Saved = PassportResult & { name: string; preset: PassportPreset }

type Run = { progress: number; label: string } | null

export function PassportPhotoPage({ route }: { route: WorkspaceRoute }) {
  const [options, setOptionsState] = useToolMemory<Options>("passport:options", DEFAULTS)
  const [file, setFile] = useToolMemory<File | null>("passport:file", null)
  const [placement, setPlacementState] = useToolMemory<Placement>("passport:placement", CENTERED)
  const [result, setResult] = useToolMemory<Saved | null>("passport:result", null)
  const [natural, setNatural] = React.useState<Size | null>(null)
  const [run, setRun] = React.useState<Run>(null)
  const [error, setError] = React.useState<string | null>(null)
  const composer = React.useRef<Composer | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => () => composer.current?.cancel(), [])

  const preset = options.preset === "custom" ? customPreset(options.custom) : PASSPORT_PRESETS.find((item) => item.id === options.preset) ?? PASSPORT_PRESETS[0]
  const pixels = presetPixels(preset)
  const aspect = pixels.width / pixels.height
  const sheetLayout = tileSheet(SHEETS[options.sheet], presetMillimetres(preset))
  const guide = headGuide(preset)
  const running = run !== null
  const enlarged = natural ? enlargement(natural, pixels, placement) : 0

  const stale = () => {
    setResult(null)
    setError(null)
  }
  const setOptions = (change: Partial<Options>) => {
    if (running) return
    setOptionsState((current) => ({ ...current, ...change }))
    stale()
  }
  const setPlacement = (next: Placement) => {
    if (running) return
    setPlacementState(next)
    stale()
  }
  const choose = () => inputRef.current?.click()
  const take = (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length || running) return
    const next = files.find((item) => item.size > 0)
    if (!next) return setError("That file is empty.")
    setFile(next)
    setNatural(null)
    setPlacementState(CENTERED)
    stale()
  }
  const clear = () => {
    if (running) return
    setFile(null)
    setNatural(null)
    setPlacementState(CENTERED)
    stale()
  }

  async function make() {
    if (!file || running) return
    setError(null)
    setRun({ progress: 0.02, label: "Starting" })
    const worker = (composer.current ??= new Composer())
    const request: PassportRequest = { kind: "passport", file, preset, size: pixels, placement, brightness: options.brightness, contrast: options.contrast, background: options.background, sheet: options.sheet }
    try {
      const made = await worker.run<PassportResult>(request, (progress, label) => setRun({ progress, label: label ?? "Working" }))
      setResult({ ...made, name: stemOf(file.name), preset })
    } catch (failure) {
      if (!(failure instanceof CancelledError)) setError(messageFor(failure, "The passport photo couldn’t be made. Try another photo or browser."))
    } finally {
      setRun(null)
    }
  }

  const sizeTag = `${preset.width}x${preset.height}${preset.unit}`.replace(/\./g, "_")
  const sheetTag = options.sheet === "a4" ? "a4" : "4x6"

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<SquareUser className="size-5" aria-hidden="true" />} title="Passport photo">
          <PresetPicker value={options.preset} onChange={(id) => setOptions({ preset: id })} disabled={running} />
          {options.preset === "custom" && <CustomSizeFields value={options.custom} onChange={(custom) => setOptions({ custom })} />}
          <Note>
            <span className="text-foreground">{formatSize(preset)}</span> is {pixels.width} × {pixels.height} px at 300 dpi. Keep the head (chin to crown) between {preset.head[0]} and {preset.head[1]} {preset.unit} tall, inside the oval. Rules differ by office and change, so check the current ones before you print.
          </Note>
          <Toggle label="Head guide" description="Shows where the head should sit for this size." checked={options.guide} onChange={(on) => setOptionsState((current) => ({ ...current, guide: on }))} />
          <div>
            <ColorField label="Background" value={options.background} onChange={(background) => setOptions({ background })} />
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Common backgrounds">
              {BACKGROUNDS.map((swatch) => (
                <button key={swatch.value} type="button" aria-pressed={options.background === swatch.value} onClick={() => setOptions({ background: swatch.value })} className={cn("flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", options.background === swatch.value ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}>
                  <span className="size-3 rounded-sm border border-border" style={{ background: swatch.value }} aria-hidden="true" /> {swatch.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">Fills the frame wherever the photo doesn’t reach. It doesn’t replace the background in the photo itself.</p>
          </div>
          <Segmented label="Print sheet" value={options.sheet} options={[{ value: "4x6", label: "4 × 6 in" }, { value: "a4", label: "A4" }]} onChange={(sheet) => setOptions({ sheet })} />
          <p className="-mt-3 text-[11px] leading-5 text-muted-foreground" data-testid="sheet-count">
            {sheetLayout.cells.length
              ? `${sheetLayout.cells.length} cop${sheetLayout.cells.length === 1 ? "y" : "ies"} on ${SHEETS[options.sheet].label}${sheetLayout.landscape ? " (landscape)" : ""}, with cut lines.`
              : `This size doesn’t fit on ${SHEETS[options.sheet].label}. Choose A4.`}
          </p>
          <MoreSettings label="Adjust photo" changed={options.brightness !== 0 || options.contrast !== 0}>
            <Slider label="Brightness" value={options.brightness} min={-50} max={50} suffix="%" onChange={(brightness) => setOptions({ brightness })} />
            <Slider label="Contrast" value={options.contrast} min={-50} max={50} suffix="%" onChange={(contrast) => setOptions({ contrast })} />
          </MoreSettings>

          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {running ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{run.label}</span><span className="tabular-nums">{Math.round(run.progress * 100)}%</span></p>
                  <ProgressBar value={run.progress} label="Making the passport photo" />
                </div>
                <ActionButton tone="secondary" onClick={() => composer.current?.cancel()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : !result ? (
              <ActionButton onClick={() => void make()} disabled={!file || !sheetLayout.cells.length} className="w-full">Make passport photo</ActionButton>
            ) : (
              <>
                <ActionButton onClick={() => downloadPdfArtifact(result.photo, `${result.name}-passport-${sizeTag}.jpg`)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download photo (JPG)</ActionButton>
                <ActionButton tone="secondary" onClick={() => downloadPdfArtifact(result.sheetJpg, `${result.name}-passport-sheet-${sheetTag}.jpg`)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download sheet (JPG)</ActionButton>
                <ActionButton tone="secondary" onClick={() => downloadPdfArtifact(result.sheetPdf, `${result.name}-passport-sheet-${sheetTag}.pdf`)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download sheet (PDF)</ActionButton>
              </>
            )}
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add a photo to start.</p>}
            {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
            <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Everything happens in this browser tab. Nothing is uploaded.
            </div>
          </div>
        </SettingsPanel>
      }
    >
      <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="passport-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id="passport-heading" className="text-[13px]/[18px] font-medium">Your photo</h2>
            <p className={cn("mt-1 text-[12px]/[16px] text-muted-foreground", file && "truncate")}>{file ? `${file.name} · ${formatBytes(file.size)}${natural ? ` · ${natural.width} × ${natural.height}` : ""}` : "A clear, front-facing photo in good light. JPG, PNG, WebP or AVIF."}</p>
          </div>
          {file && (
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={clear} disabled={running} aria-label="Remove photo"><Trash2 className="size-4" aria-hidden="true" /> Remove</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Replace className="size-4" aria-hidden="true" /> Replace</ActionButton>
            </div>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" accept={IMAGE_ACCEPT} aria-label="Choose a photo" tabIndex={-1} onChange={(event) => { take(event.target.files); event.target.value = "" }} />
        <div className="p-3 sm:p-5">
          {!file ? (
            <DropZone title="Drop a portrait photo here" hint="or choose one from this device. Then frame the face, adjust it, and get a print-ready photo and sheet." action="Choose a photo" onChoose={choose} onFiles={take} />
          ) : (
            <div className="space-y-4">
              <div className="flex justify-center rounded-2xl border border-border bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px] p-4 sm:p-6">
                <PlacedPhoto
                  key={`${file.name}-${file.size}-${file.lastModified}`}
                  file={file}
                  aspect={aspect}
                  placement={placement}
                  limits={LIMITS}
                  onChange={setPlacement}
                  onNatural={setNatural}
                  filter={adjustFilter(options.brightness, options.contrast)}
                  label={`Photo framed at ${formatSize(preset)}`}
                  disabled={running}
                  data-testid="passport-frame"
                  className="shadow-sm ring-1 ring-black/10"
                  style={{ aspectRatio: aspect, width: `min(100%, calc(min(55vh, 460px) * ${aspect}))`, background: options.background }}
                >
                  {options.guide && <HeadGuide guide={guide} />}
                </PlacedPhoto>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="w-full max-w-xs min-w-0"><ZoomControls placement={placement} limits={LIMITS} natural={natural} frame={{ width: aspect, height: 1 }} onChange={setPlacement} disabled={running} /></div>
                <p className="text-[11px] leading-5 text-muted-foreground">Drag to move, scroll or use the slider to zoom. Focused, the arrow keys move it and + / − zoom.</p>
              </div>
              {enlarged > PASSPORT_MAX_ENLARGE && (
                <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" role="status" data-testid="passport-low-res">
                  This photo is enlarged {enlarged.toFixed(1)}× to make {pixels.width} × {pixels.height} px, so the print may look soft. A photo with more pixels will print sharper.
                </p>
              )}
              {result && <PassportResults result={result} />}
            </div>
          )}
        </div>
      </section>
    </ImageToolLayout>
  )
}

function PresetPicker({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const choices = [...PASSPORT_PRESETS.map((preset) => ({ id: preset.id, label: preset.label, size: formatSize(preset) })), { id: "custom", label: "Custom size", size: "mm or in" }]
  return (
    <fieldset>
      <legend className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Size</legend>
      <div className="mt-2 grid gap-1.5">
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            aria-pressed={value === choice.id}
            disabled={disabled}
            onClick={() => onChange(choice.id)}
            className={cn("flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 @4xl:min-h-8 text-left text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", value === choice.id ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border bg-background/30 text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}
          >
            <span className="min-w-0 truncate">{choice.label}</span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{choice.size}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function CustomSizeFields({ value, onChange }: { value: CustomSize; onChange: (value: CustomSize) => void }) {
  const limits = CUSTOM_LIMITS[value.unit]
  const setUnit = (unit: Unit) => {
    if (unit === value.unit) return
    const convert = (length: number) => (unit === "in" ? Math.round((length / 25.4) * 100) / 100 : Math.round(length * 25.4))
    onChange({ unit, width: convert(value.width), height: convert(value.height) })
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Width" value={value.width} min={limits.min} max={limits.max} step={limits.step} suffix={value.unit} onChange={(width) => width !== undefined && onChange({ ...value, width })} />
        <NumberField label="Height" value={value.height} min={limits.min} max={limits.max} step={limits.step} suffix={value.unit} onChange={(height) => height !== undefined && onChange({ ...value, height })} />
      </div>
      <Segmented label="Units" value={value.unit} options={[{ value: "mm", label: "Millimetres" }, { value: "in", label: "Inches" }]} onChange={setUnit} />
    </div>
  )
}

function HeadGuide({ guide }: { guide: ReturnType<typeof headGuide> }) {
  const { oval } = guide
  const cx = (oval.x + oval.width / 2) * 100
  const cy = (oval.y + oval.height / 2) * 100
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-testid="head-guide">
      {/* Each line twice, dark under light, so the guide shows on any photo. */}
      {["rgba(0,0,0,0.45)", "rgba(255,255,255,0.95)"].map((stroke, index) => (
        <g key={stroke} fill="none" stroke={stroke} strokeWidth={index ? 1.25 : 3} vectorEffect="non-scaling-stroke">
          <ellipse cx={cx} cy={cy} rx={(oval.width / 2) * 100} ry={(oval.height / 2) * 100} strokeDasharray={index ? "5 4" : undefined} vectorEffect="non-scaling-stroke" />
          <line x1={10} x2={90} y1={guide.eyes * 100} y2={guide.eyes * 100} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
          <line x1={30} x2={70} y1={guide.crown * 100} y2={guide.crown * 100} vectorEffect="non-scaling-stroke" />
          <line x1={30} x2={70} y1={guide.chin * 100} y2={guide.chin * 100} vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  )
}

function ResultImage({ blob, label, className, style }: { blob: Blob; label: string; className?: string; style?: React.CSSProperties }) {
  const ref = useBlobImage(blob)
  // eslint-disable-next-line @next/next/no-img-element -- a local blob preview
  return <img ref={ref} alt={label} className={cn("block h-auto max-w-full shadow-sm ring-1 ring-black/10", className)} style={style} />
}

function PassportResults({ result }: { result: Saved }) {
  const { layout } = result
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="passport-result" aria-live="polite">
      <h3 className="text-[13px]/[18px] font-medium">Ready to print</h3>
      <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
        Photo: {formatSize(result.preset)}, {presetPixels(result.preset).width} × {presetPixels(result.preset).height} px, 300 dpi, {formatBytes(result.photo.size)}.
        Sheet: {layout.cells.length} copies, {result.sheetSize.width} × {result.sheetSize.height} px. Print the sheet at 100% (actual size), not “fit to page”.
      </p>
      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] items-end gap-4">
        <figure className="flex flex-col items-center gap-2">
          <ResultImage blob={result.photo} label="The finished passport photo" className="max-h-56 w-auto" />
          <figcaption className="text-[11px] text-muted-foreground">Single photo</figcaption>
        </figure>
        <figure className="flex flex-col items-center gap-2">
          <ResultImage blob={result.sheetJpg} label="The print sheet" className="max-h-56 w-auto" />
          <figcaption className="text-[11px] text-muted-foreground">Print sheet</figcaption>
        </figure>
      </div>
    </div>
  )
}

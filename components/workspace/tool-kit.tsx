"use client"

import * as React from "react"
import { PiArrowCounterClockwise, PiCaretDown, PiCheckCircle, PiDownloadSimple, PiInfo, PiShieldCheck, PiSpinnerGap, PiUploadSimple, PiWarningCircle, PiX } from "react-icons/pi"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { cn } from "@/lib/utils"
import { segmentedItem, segmentedTrack } from "@/components/studio-editor/kit"
import { HalftoneField } from "@/components/ui/halftone"
import { warmUpNow } from "@/lib/workspace/warm-up"
import { notify } from "@/lib/workspace/notify"

/*
 * The building blocks of a simple tool page, so every tool looks and behaves the same:
 *
 *   <ToolPage …>
 *     <ToolColumns inspector={<InspectorPanel>…settings… <ToolProgress/> <ActionButton/> <ToolAlert/> <ToolResult/> <InspectorNote/></InspectorPanel>}>
 *       <ToolPanel title="Your PDF" description="…" actions={…}>
 *         {files.length ? <FileList>{<FileRow/>…}</FileList> : <DropZone/>}
 *       </ToolPanel>
 *     </ToolColumns>
 *   </ToolPage>
 *
 * Text is 13/12/11px, controls are 32px (36px for the main action, 44px when stacked on touch screens).
 */

/** Files (or a preview) on the left, the settings card on the right; stacked when the page is narrow. */
export function ToolColumns({ children, inspector, wide = false, className }: { children: React.ReactNode; inspector?: React.ReactNode; wide?: boolean; className?: string }) {
  return (
    <div className={cn("mt-8 grid items-start gap-5", wide ? "@4xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.5fr)]" : "@4xl:grid-cols-[minmax(0,1fr)_320px]", className)}>
      {children}
      {inspector}
    </div>
  )
}

/** The card the files sit in: a title row (with actions such as "Add PDFs") over its content. */
export function ToolPanel({ id, title, description, actions, children, className, bodyClassName, busy, ...props }: Omit<React.ComponentProps<"section">, "title"> & {
  /** Id of the title, for aria-labelledby. Made up from `title` when left out. */
  id?: string
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  bodyClassName?: string
  busy?: boolean
}) {
  const fallback = React.useId()
  const headingId = id ?? `tool-panel-${fallback.replace(/:/g, "")}`
  return (
    <section className={cn("placeholder-panel flex min-w-0 flex-col overflow-hidden rounded-3xl", className)} aria-labelledby={headingId} aria-busy={busy || undefined} {...props}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-[13px]/[18px] font-medium text-foreground">{title}</h2>
          {description && <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {/* An empty panel's drop zone fills it, however tall the settings column beside it makes the panel. */}
      <div className={cn("flex-1 p-4 sm:p-5 has-[>[data-drop-zone]]:flex has-[>[data-drop-zone]]:flex-col", bodyClassName)}>{children}</div>
    </section>
  )
}

/**
 * The dashed drop target shown before any file is added. Clicking it calls `onChoose` (open your file input);
 * dropping files calls `onFiles`. While `busy`, it shows a spinner and `busyTitle` and ignores drops.
 */
export function DropZone({ title, hint, action, limits, onChoose, onFiles, busy = false, busyTitle = "Reading…", icon, disabled = false, size = "lg", className, children, ...props }: Omit<React.ComponentProps<"button">, "title" | "onDrop"> & {
  /** "Drop a PDF here" */
  title: React.ReactNode
  /** "or choose one from this device" */
  hint?: React.ReactNode
  /** The pill label, such as "Choose PDF". */
  action: React.ReactNode
  /** The small print under the pill, such as "250 MB per file". */
  limits?: React.ReactNode
  onChoose: () => void
  onFiles: (files: FileList) => void
  busy?: boolean
  busyTitle?: React.ReactNode
  /** Replaces the upload arrow, for tools that start from something other than a file. */
  icon?: React.ReactNode
  /** "lg" fills a tool's main column; "md" is shorter, for a drop zone beside other content. */
  size?: "lg" | "md"
}) {
  const [dragging, setDragging] = React.useState(false)
  const inactive = busy || disabled
  return (
    <button
      type="button"
      onClick={onChoose}
      disabled={inactive}
      aria-busy={busy || undefined}
      // Reaching for the drop zone starts the tool's engine downloads, so they're done by the time a file is chosen.
      onPointerEnter={warmUpNow}
      onFocus={warmUpNow}
      onDragEnter={(event) => { event.preventDefault(); warmUpNow(); if (!inactive) setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); if (!inactive && event.dataTransfer.files.length) onFiles(event.dataTransfer.files) }}
      className={cn(
        "group relative isolate flex flex-1 overflow-hidden [&>:not(canvas)]:relative w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
        size === "lg" ? "min-h-[300px] @4xl:min-h-[380px]" : "min-h-[220px]",
        dragging ? "border-foreground/50 bg-foreground/[0.02]" : "border-border bg-background/20 enabled:hover:border-foreground/30 enabled:hover:bg-foreground/[0.02]",
        className,
      )}
      {...props}
      data-drop-zone=""
      data-dragging={dragging || undefined}
    >
      <HalftoneField dragging={dragging} busy={busy} />
      <span className={cn("flex size-14 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-data-[dragging]:-translate-y-1 group-data-[dragging]:scale-105 group-data-[dragging]:text-foreground transition-[color,transform,box-shadow] duration-300 ease-out group-enabled:group-hover:text-foreground [&_svg]:size-6", busy && "-translate-y-0.5 text-foreground shadow-md")}>
        {busy ? <ReadingGlyph /> : icon ?? <PiUploadSimple aria-hidden="true" />}
      </span>
      <span className="mt-5 text-[15px]/[22px] font-medium text-foreground">{busy ? busyTitle : title}</span>
      {hint && !busy && <span className="mt-1.5 max-w-sm text-[13px]/[20px] text-muted-foreground">{hint}</span>}
      {!busy && <ActionLabel className="mt-5">{action}</ActionLabel>}
      {limits && !busy && <span className="mt-4 text-[11px] text-muted-foreground">{limits}</span>}
      {children}
    </button>
  )
}

/** A small page being read: it drops into the tile, and a scan line passes over its lines. Shown while a file is read. */
function ReadingGlyph() {
  return (
    <span className="reading-glyph relative block h-[26px] w-[21px]" aria-hidden="true">
      <span className="absolute inset-0 rounded-[3px] border-[1.5px] border-current" />
      <span className="absolute top-0 right-0 size-[7px] rounded-bl-[2px] border-b-[1.5px] border-l-[1.5px] border-current bg-card" />
      <span className="absolute top-[8px] left-[4px] h-[1.5px] w-[9px] rounded-full bg-current opacity-60" />
      <span className="absolute top-[12.5px] left-[4px] h-[1.5px] w-[11px] rounded-full bg-current opacity-60" />
      <span className="absolute top-[17px] left-[4px] h-[1.5px] w-[7px] rounded-full bg-current opacity-60" />
      <span className="reading-scan absolute inset-x-[-3px] top-0 h-[2px] rounded-full bg-current" />
    </span>
  )
}

/** A list of FileRows. */
export function FileList({ className, ...props }: React.ComponentProps<"ol">) {
  return <ol className={cn("space-y-2", className)} {...props} />
}

/**
 * One file: a thumbnail (or an icon), its name and a short detail line, then row actions such as Replace or
 * Remove. `selected` outlines it (for a list that drives a preview); `error` shows under it.
 */
export function FileRow({ icon, thumbnail, name, detail, actions, selected = false, error, as: Tag = "li", className, children, ...props }: Omit<React.HTMLAttributes<HTMLElement>, "children"> & {
  icon?: React.ReactNode
  thumbnail?: React.ReactNode
  name: React.ReactNode
  detail?: React.ReactNode
  actions?: React.ReactNode
  selected?: boolean
  error?: React.ReactNode
  as?: "li" | "div"
  className?: string
  /** Replaces the name and detail, such as a button that selects the row. */
  children?: React.ReactNode
}) {
  return (
    <Tag className={cn("rounded-2xl border bg-card p-3 shadow-sm", selected ? "border-foreground/35" : "border-border", className)} {...props}>
      <div className="flex items-center gap-3">
        {children ?? (
          <>
            {thumbnail ?? <FileIcon>{icon}</FileIcon>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]/[18px] font-medium text-foreground" title={typeof name === "string" ? name : undefined}>{name}</span>
              {detail && <span className="mt-0.5 block text-[11px]/[16px] text-muted-foreground">{detail}</span>}
            </span>
          </>
        )}
        {actions && <span className="flex shrink-0 items-center gap-0.5">{actions}</span>}
      </div>
      {error && <p className="mt-2.5 flex items-start gap-2 text-[12px] leading-5 text-foreground [overflow-wrap:anywhere]"><PiWarningCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{error}</p>}
    </Tag>
  )
}

/** The square icon tile at the start of a FileRow. */
export function FileIcon({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background/40 text-muted-foreground [&_svg]:size-[18px]", className)}>{children}</span>
}

/** A 32px icon button for a FileRow (move, remove, download). `tone="danger"` for Remove. */
export function RowAction({ label, tone, className, children, ...props }: React.ComponentProps<"button"> & { label: string; tone?: "danger" }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-25 [&_svg]:size-3.5", tone === "danger" && "hover:bg-destructive/10 hover:text-destructive", className)} {...props}>
      {children}
    </button>
  )
}

/** A small text button for a FileRow, such as "Replace". */
export function RowButton({ className, ...props }: React.ComponentProps<"button">) {
  return <button type="button" className={cn("h-8 shrink-0 rounded-lg border border-border px-2.5 text-[11px] font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40", className)} {...props} />
}

/** The dashed "Add one more PDF" button under a list that still needs files. */
export function AddMoreButton({ className, children, ...props }: React.ComponentProps<"button">) {
  return (
    <button type="button" className={cn("mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-4 text-[12px]/[16px] font-medium text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:size-4", className)} {...props}>
      {children}
    </button>
  )
}

/** A block of settings inside the inspector, under a hairline. */
export function InspectorSection({ title, className, children }: { title?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("mt-5 border-t border-border pt-5", className)}>
      {title && <p className="mb-3 text-[12px] font-semibold text-foreground/90">{title}</p>}
      <div className="space-y-4">{children}</div>
    </div>
  )
}

/** Rarely used settings, folded away under "More options". */
export function MoreSettings({ label = "More options", defaultOpen = false, children }: { label?: React.ReactNode; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="group/more rounded-xl border border-border bg-background/20" open={defaultOpen || undefined}>
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-[12px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {label}
        <PiCaretDown className="size-3.5 text-muted-foreground transition-transform group-open/more:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="space-y-4 border-t border-border p-3">{children}</div>
    </details>
  )
}

/**
 * The working state: a label, an optional percentage bar and a Cancel button. Announced politely.
 * Leave `percent` out for work that can't be measured.
 */
export function ToolProgress({ label, percent, note, onCancel, className }: { label: React.ReactNode; percent?: number | null; note?: React.ReactNode; onCancel?: () => void; className?: string }) {
  const value = percent == null ? null : Math.round(Math.min(100, Math.max(0, percent)))
  return (
    <div className={cn("mt-5", className)} role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2 text-foreground"><PiSpinnerGap className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /><span className="truncate">{label}</span></span>
        {value !== null && <span className="tabular-nums">{value}%</span>}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={typeof label === "string" ? label : "Progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}>
        <div className={cn("progress-dither h-full rounded-l-full bg-primary", value === null ? "w-1/3 animate-[tool-progress_1.4s_ease-in-out_infinite] motion-reduce:animate-none" : "transition-[width] duration-300")} style={value === null ? undefined : { width: `${value}%` }} />
      </div>
      {note && <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{note}</p>}
      {onCancel && <ActionButton tone="secondary" size="md" onClick={onCancel} className="mt-3 w-full"><PiX className="size-4" aria-hidden="true" /> Cancel</ActionButton>}
    </div>
  )
}

const alertTones = {
  error: { icon: PiWarningCircle, className: "border-destructive/30 bg-destructive/[0.07] text-foreground", role: "alert" },
  warning: { icon: PiWarningCircle, className: "border-border bg-background/30 text-foreground", role: "status" },
  info: { icon: PiInfo, className: "border-border bg-background/30 text-muted-foreground", role: "status" },
} as const

/**
 * An error, warning or note inside a tool. Errors are announced at once (role="alert"), and an error that appears
 * out of view (below the fold, or in a panel scrolled away) is also shown as a toast, so it can't go unnoticed.
 */
export function ToolAlert({ tone = "error", title, children, action, className }: { tone?: keyof typeof alertTones; title?: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  const { icon: Icon, className: toneClass, role } = alertTones[tone]
  const ref = React.useRef<HTMLDivElement>(null)
  const shown = React.useRef("")
  // Runs after every render but acts only when the message itself changed, so re-renders never repeat a toast.
  React.useEffect(() => {
    const element = ref.current
    if (tone !== "error" || !element || element.innerText === shown.current) return
    shown.current = element.innerText
    const box = element.getBoundingClientRect()
    if (box.height && box.top >= 0 && box.bottom <= window.innerHeight) return
    const [heading, ...rest] = element.innerText.split("\n").map((line) => line.trim()).filter(Boolean)
    if (!heading) return
    notify.error(title ? heading : "Something went wrong", { id: "tool-error", description: title ? rest.join(" ") : heading })
  })
  return (
    <div ref={ref} role={role} className={cn("mt-3 flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-[12px] leading-5 [overflow-wrap:anywhere]", toneClass, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium text-foreground">{title}</p>}
        {children && <div className={title ? "text-muted-foreground" : undefined}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  )
}

/**
 * The finished state: what was made, a Download button (the file was already downloaded once) and
 * "Start over", which clears the tool for the next file.
 */
export function ToolResult({ title = "Done", detail, fileName, size, onDownload, downloadLabel, onStartOver, startOverLabel = "Start over", children, className }: {
  title?: React.ReactNode
  detail?: React.ReactNode
  fileName?: string
  /** Bytes, shown after the file name. */
  size?: number
  onDownload?: () => void
  /** Defaults to "Download again", since the file is saved as soon as it's made. */
  downloadLabel?: string
  onStartOver?: () => void
  startOverLabel?: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div role="status" className={cn("dither-in mt-3 rounded-2xl border border-border bg-background/30 p-3.5", className)}>
      <p className="flex items-start gap-2 text-[12px]/[18px] font-medium text-foreground"><PiCheckCircle className="mt-px size-4 shrink-0" aria-hidden="true" /><span className="min-w-0">{title}</span></p>
      {detail && <p className="mt-1 pl-6 text-[11px] leading-4 text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>}
      {fileName && <p className="mt-1 truncate pl-6 text-[11px] leading-4 text-muted-foreground" title={fileName}>{fileName}{size != null ? ` · ${formatFileSize(size)}` : ""}</p>}
      {children}
      {(onDownload || onStartOver) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {onDownload && <ActionButton tone="secondary" size="sm" onClick={onDownload} className="flex-1"><PiDownloadSimple className="size-3.5" aria-hidden="true" /> {downloadLabel ?? "Download again"}</ActionButton>}
          {onStartOver && <ActionButton tone="secondary" size="sm" onClick={onStartOver} className="flex-1"><PiArrowCounterClockwise className="size-3.5" aria-hidden="true" /> {startOverLabel}</ActionButton>}
        </div>
      )}
    </div>
  )
}

/** The quiet privacy line at the foot of a settings card. */
export function InspectorNote({ icon, children, className }: { icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mt-5 flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-4 text-muted-foreground", className)}>
      <span className="mt-px shrink-0 text-foreground/70 [&_svg]:size-3.5">{icon ?? <PiShieldCheck aria-hidden="true" />}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** The one main button of a tool, full width at the foot of its settings. */
export function ToolAction({ busy = false, icon, busyLabel, children, className, ...props }: React.ComponentProps<typeof ActionButton> & { busy?: boolean; icon?: React.ReactNode; busyLabel?: React.ReactNode }) {
  return (
    <ActionButton className={cn("mt-6 w-full", className)} {...props}>
      {busy ? <PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : icon ?? <PiDownloadSimple className="size-4" aria-hidden="true" />}
      {busy && busyLabel ? busyLabel : children}
    </ActionButton>
  )
}

/* ------------------------------------------------------------------------------------------------------------
 * Settings fields: one label style, 36px controls, the same focus ring everywhere.
 * ---------------------------------------------------------------------------------------------------------- */

export const fieldLabelClassName = "text-[12px] font-medium text-foreground/80"
export const fieldControlClassName = "h-9 w-full rounded-xl border border-border bg-background/30 px-3 text-[12px]/[16px] text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"

/** The short label over a setting. */
export function FieldLabel({ children, className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn(fieldLabelClassName, className)} {...props}>{children}</span>
}

/** The small grey line under a setting. */
export function FieldHint({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("mt-1.5 block text-[11px] leading-4 text-muted-foreground", className)}>{children}</span>
}

/** A short explanation in a quiet box, such as what a compression level does. */
export function SettingNote({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground", className)}>{children}</p>
}

export type Choice<T extends string = string> = { value: T; label: React.ReactNode; title?: string }

/** A row of mutually exclusive buttons (aria-pressed), such as PNG / JPG. */
export function SegmentedField<T extends string>({ label, value, options, onChange, columns, disabled, className }: { label: React.ReactNode; value: T; options: readonly Choice<T>[]; onChange: (value: T) => void; columns?: number; disabled?: boolean; className?: string }) {
  return (
    <fieldset disabled={disabled} className={className}>
      <legend className={fieldLabelClassName}>{label}</legend>
      <div className={cn("mt-2", segmentedTrack)} style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button key={option.value} type="button" title={option.title} aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={cn("min-h-8 px-2 text-[12px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", segmentedItem(value === option.value))}>
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** A labelled text input with an optional hint and suffix. */
export function TextField({ label, hint, suffix, className, inputClassName, ...props }: Omit<React.ComponentProps<"input">, "className"> & { label: React.ReactNode; hint?: React.ReactNode; suffix?: React.ReactNode; className?: string; inputClassName?: string }) {
  return (
    <label className={cn("block", className)}>
      <FieldLabel>{label}</FieldLabel>
      {suffix ? (
        <span className="mt-2 flex h-9 items-center gap-2 rounded-xl border border-input bg-background/30 px-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
          <input className={cn("min-w-0 flex-1 bg-transparent text-[12px]/[16px] text-foreground outline-none disabled:opacity-50", inputClassName)} {...props} />
          <span className="shrink-0 text-[11px] text-muted-foreground">{suffix}</span>
        </span>
      ) : (
        <input className={cn(fieldControlClassName, "mt-2", inputClassName)} {...props} />
      )}
      {hint && <FieldHint>{hint}</FieldHint>}
    </label>
  )
}

/** A labelled native select. */
export function SelectField({ label, hint, options, className, ...props }: Omit<React.ComponentProps<"select">, "className" | "children"> & { label: React.ReactNode; hint?: React.ReactNode; options: readonly { value: string; label: string }[]; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <FieldLabel>{label}</FieldLabel>
      <select className={cn(fieldControlClassName, "mt-2 bg-background")} {...props}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {hint && <FieldHint>{hint}</FieldHint>}
    </label>
  )
}

/** An on/off setting with a title and a short description (role="switch"). */
export function ToggleField({ label, description, checked, onChange, disabled, className }: { label: React.ReactNode; description?: React.ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={cn("flex w-full items-center gap-3 rounded-xl border border-border bg-background/30 p-3 text-left outline-none transition-colors hover:bg-background/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", className)}>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px]/[16px] font-medium text-foreground">{label}</span>
        {description && <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{description}</span>}
      </span>
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted")} aria-hidden="true">
        <span className={cn("absolute top-0.5 size-4 rounded-full shadow-sm transition-transform motion-reduce:transition-none", checked ? "translate-x-[18px] bg-primary-foreground" : "translate-x-0.5 bg-background")} />
      </span>
    </button>
  )
}

/** A labelled colour picker that shows its hex value. */
export function ColorField({ label, value, onChange, className }: { label: React.ReactNode; value: string; onChange: (value: string) => void; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <FieldLabel>{label}</FieldLabel>
      <span className="mt-2 flex h-9 items-center gap-2 rounded-xl border border-input bg-background/30 px-2 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="size-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
        <span className="font-mono text-[11px] text-muted-foreground">{value}</span>
      </span>
    </label>
  )
}

/** 1 KB, 3.4 MB: file sizes as tools show them. */
export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

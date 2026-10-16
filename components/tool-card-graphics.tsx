"use client"

import * as React from "react"
import { SignatureCardGraphic } from "@/components/signature-card-graphic"

type ToolGraphicProps = {
  toolName: string
  isFeature?: boolean
  className?: string
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>
}

export function ToolCardGraphic({ toolName, isFeature, className, icon: Icon }: ToolGraphicProps) {
  if (isFeature || toolName === "Edit PDF & Add Signature" || toolName === "Edit PDF") {
    return <SignatureCardGraphic className={className} />
  }

  switch (toolName) {
    case "Sign PDF":
    case "Add Signature":
      return <SignPdfGraphic className={className} />
    case "Merge PDFs":
      return <MergePdfsGraphic className={className} />
    case "Compress PDF":
      return <CompressPdfGraphic className={className} />
    case "Split PDF":
      return <SplitPdfGraphic className={className} />
    case "PDF to Word":
      return <PdfToWordGraphic className={className} />
    case "Images to PDF":
    case "Export PDF Images":
      return <ImagesToPdfGraphic className={className} />
    case "Scan Document":
      return <ScanDocumentGraphic className={className} />
    case "PDF Workflow Builder":
      return <WorkflowBuilderGraphic className={className} />
    case "Document to PDF":
      return <DocToPdfGraphic className={className} />
    case "Protect PDF":
      return <ProtectPdfGraphic className={className} />
    case "Redact PDF":
      return <RedactPdfGraphic className={className} />
    case "Summarize PDF":
      return <SummarizePdfGraphic className={className} />
    case "Ask your PDF":
      return <AskPdfGraphic className={className} />
    case "Create Invoice":
      return <InvoiceGraphic className={className} />
    case "Share for Review":
      return <ShareReviewGraphic className={className} />
    case "P2P File Share":
      return <P2PShareGraphic className={className} />
    case "Collab Whiteboard":
      return <WhiteboardGraphic className={className} />
    default:
      if (Icon) {
        return <UniversalToolGraphic icon={Icon} className={className} />
      }
      return null
  }
}

// 1. Sign PDF: Document contract with official seal and flowing signature
function SignPdfGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sign-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id="sign-sig-stroke" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--tool-accent, #dd626c)" />
          <stop offset="100%" stopColor="var(--tool-accent, #dd626c)" />
        </linearGradient>
        <radialGradient id="sign-nib-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g transform="rotate(-6 115 85)">
        {/* Document sheet */}
        <rect
          x="34"
          y="16"
          width="134"
          height="136"
          rx="12"
          fill="url(#sign-card-surface)"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeOpacity="0.45"
        />

        {/* Top fold */}
        <path d="M 148 16 L 168 36 L 154 36 C 150.5 36 148 33.5 148 30 Z" fill="currentColor" fillOpacity="0.25" />
        <path d="M 148 16 L 168 36" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.48" />

        {/* Header lines */}
        <rect x="48" y="32" width="24" height="11" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="78" y="34" width="56" height="6" rx="3" fill="currentColor" fillOpacity="0.5" />

        {/* Skeleton lines */}
        <rect x="48" y="54" width="104" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="48" y="62" width="92" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="48" y="70" width="98" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />

        {/* Verified Ribbon Seal */}
        <g transform="translate(132, 60)">
          <path d="M 6 18 L 9 27 L 13 22 L 17 27 L 20 18 Z" fill="var(--tool-accent, #dd626c)" fillOpacity="0.8" />
          <circle cx="13" cy="11" r="11" fill="var(--tool-accent, #dd626c)" fillOpacity="0.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" strokeDasharray="3 1.5" />
          <path d="M 8.5 11 L 11.5 14 L 17 8.5" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Signature Line */}
        <line x1="48" y1="120" x2="148" y2="120" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
        <path d="M 49 116 L 53 120 M 53 116 L 49 120" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.2" />

        {/* Cursive Signature */}
        <path
          d="M 58 116
             C 62 102, 70 94, 76 98
             C 82 102, 76 118, 86 115
             C 94 112, 100 102, 108 100
             C 114 98, 118 114, 126 110
             C 134 106, 142 96, 148 90"
          fill="none"
          stroke="url(#sign-sig-stroke)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M 68 122 C 92 125, 122 123, 146 117" stroke="url(#sign-sig-stroke)" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* Floating Pen Tip */}
      <g transform="translate(150, 96) rotate(-40)">
        <circle cx="0" cy="0" r="10" fill="url(#sign-nib-glow)" />
        <circle cx="0" cy="0" r="2" fill="#ffffff" />
        <path d="M 0 0 L -4 -10 C -4 -12, -2 -13, 0 -13 C 2 -13, 4 -12, 4 -10 Z" fill="#d2d2d7" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.5" />
        <rect x="-3" y="-34" width="6" height="21" rx="1.5" fill="#a1a1a6" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.4" />
        <rect x="-3.5" y="-15" width="7" height="2" rx="0.5" fill="var(--tool-accent, #dd626c)" />
      </g>
    </svg>
  )
}

// 2. Merge PDFs: Multiple documents joining into a combined binder stack
function MergePdfsGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="merge-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Back Sheet 1 (tilted left) */}
      <g transform="rotate(-12 70 70)">
        <rect x="26" y="24" width="82" height="106" rx="10" fill="url(#merge-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.38" />
        <rect x="36" y="38" width="18" height="8" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.85" />
        <rect x="60" y="39" width="36" height="5" rx="2.5" fill="currentColor" fillOpacity="0.45" />
        <rect x="36" y="54" width="62" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.35" />
        <rect x="36" y="61" width="54" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.28" />
      </g>

      {/* Back Sheet 2 (tilted right) */}
      <g transform="rotate(10 140 70)">
        <rect x="100" y="20" width="82" height="106" rx="10" fill="url(#merge-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.38" />
        <rect x="110" y="34" width="18" height="8" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.85" />
        <rect x="134" y="35" width="36" height="5" rx="2.5" fill="currentColor" fillOpacity="0.45" />
        <rect x="110" y="50" width="62" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.35" />
        <rect x="110" y="57" width="52" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.28" />
      </g>

      {/* Combined Merged Foreground Stack */}
      <g transform="translate(60, 46)">
        {/* Layer 2 underneath */}
        <rect x="4" y="-4" width="88" height="108" rx="10" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.3" />
        {/* Top unified document */}
        <rect x="0" y="0" width="88" height="108" rx="10" fill="url(#merge-card-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.48" />
        {/* Unified badge */}
        <rect x="12" y="14" width="22" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="40" y="16" width="36" height="6" rx="3" fill="currentColor" fillOpacity="0.5" />
        <rect x="12" y="32" width="64" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="12" y="40" width="56" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="12" y="48" width="60" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />

        {/* Central Merge Ring Badge */}
        <g transform="translate(68, 76)">
          <circle cx="12" cy="12" r="13" fill="var(--tool-accent, #dd626c)" fillOpacity="1" />
          {/* Plus icon inside */}
          <line x1="12" y1="7" x2="12" y2="17" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="7" y1="12" x2="17" y2="12" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}

// 3. Compress PDF: Document with inward compression arrows reducing file size
function CompressPdfGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="comp-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Center Compressed PDF Sheet */}
      <g transform="rotate(-4 110 85)">
        <rect x="52" y="20" width="102" height="130" rx="11" fill="url(#comp-card-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
        {/* Fold */}
        <path d="M 136 20 L 154 38 L 142 38 C 138.5 38 136 35.5 136 32 Z" fill="currentColor" fillOpacity="0.25" />
        {/* Header */}
        <rect x="66" y="34" width="22" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="94" y="36" width="46" height="5.5" rx="2.75" fill="currentColor" fillOpacity="0.5" />
        {/* Content lines */}
        <rect x="66" y="52" width="74" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="66" y="60" width="66" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="66" y="68" width="70" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="66" y="76" width="50" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />

        {/* Reduction pill badge: "-75%" */}
        <g transform="translate(66, 96)">
          <rect x="0" y="0" width="64" height="22" rx="6" fill="var(--tool-accent, #dd626c)" fillOpacity="0.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />
          <path d="M 10 11 L 14 15 L 18 11" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <text x="38" y="15" fill="var(--tool-accent, #dd626c)" fontSize="10" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">
            -75%
          </text>
        </g>
      </g>

      {/* Inward compression arrow left */}
      <g transform="translate(26, 76)">
        <path d="M 2 8 L 16 8 M 10 2 L 16 8 L 10 14" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* Inward compression arrow right */}
      <g transform="translate(172, 76)">
        <path d="M 16 8 L 2 8 M 8 2 L 2 8 L 8 14" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

// 4. Split PDF: Document dividing along a perforated scissor cut line
function SplitPdfGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="split-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Left split half (Page 1) */}
      <g transform="translate(34, 22) rotate(-5)">
        <rect x="0" y="0" width="60" height="126" rx="9" fill="url(#split-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <rect x="10" y="14" width="20" height="9" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="10" y="32" width="40" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="10" y="40" width="34" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="10" y="48" width="38" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="10" y="56" width="28" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />
        {/* Page 1 indicator */}
        <circle cx="20" cy="104" r="8" fill="currentColor" fillOpacity="0.15" />
        <text x="20" y="107" fill="currentColor" fontSize="8" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">1</text>
      </g>

      {/* Right split half (Page 2) */}
      <g transform="translate(116, 22) rotate(5)">
        <rect x="0" y="0" width="60" height="126" rx="9" fill="url(#split-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <rect x="10" y="14" width="20" height="9" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="10" y="32" width="40" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="10" y="40" width="36" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="10" y="48" width="32" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="10" y="56" width="38" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />
        {/* Page 2 indicator */}
        <circle cx="40" cy="104" r="8" fill="currentColor" fillOpacity="0.15" />
        <text x="40" y="107" fill="currentColor" fontSize="8" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">2</text>
      </g>

      {/* Center Dashed Separation Line */}
      <line x1="105" y1="18" x2="105" y2="152" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.8" strokeDasharray="4 3" strokeOpacity="1" />

      {/* Scissor Cutting Icon in Center */}
      <g transform="translate(95, 74)">
        <circle cx="10" cy="10" r="13" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.3" />
        {/* Scissor blades */}
        <path d="M 6 6 L 14 14 M 6 14 L 14 6" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="5" cy="5" r="2.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" fill="none" />
        <circle cx="5" cy="15" r="2.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" fill="none" />
      </g>
    </svg>
  )
}

// 5. PDF to Word: PDF file morphing into editable Word document
function PdfToWordGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="conv-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Left PDF Card */}
      <g transform="translate(32, 28) rotate(-7)">
        <rect x="0" y="0" width="64" height="92" rx="9" fill="url(#conv-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        {/* PDF Red Badge */}
        <rect x="10" y="12" width="22" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="1" />
        <text x="21" y="19.5" fill="#ffffff" fontSize="6.5" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">PDF</text>
        <rect x="10" y="30" width="44" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.4" />
        <rect x="10" y="37" width="38" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.32" />
        <rect x="10" y="44" width="42" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.28" />
        <rect x="10" y="51" width="30" height="3.5" rx="1.75" fill="currentColor" fillOpacity="0.24" />
      </g>

      {/* Center Flow Transition Arrow */}
      <g transform="translate(95, 62)">
        <circle cx="10" cy="10" r="13" fill="var(--tool-accent, #dd626c)" fillOpacity="0.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />
        <path d="M 6 10 L 14 10 M 11 6.5 L 14.5 10 L 11 13.5" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* Right Word Card */}
      <g transform="translate(114, 40) rotate(5)">
        <rect x="0" y="0" width="66" height="96" rx="9" fill="url(#conv-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.48" />
        {/* Word / DOC Badge */}
        <rect x="10" y="12" width="22" height="10" rx="3" fill="#2563eb" fillOpacity="1" />
        <text x="21" y="19.5" fill="#ffffff" fontSize="6.5" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">DOC</text>
        <rect x="36" y="14" width="20" height="6" rx="2" fill="currentColor" fillOpacity="0.45" />
        {/* Paragraphs with editing cursor */}
        <rect x="10" y="30" width="46" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="10" y="38" width="40" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="10" y="46" width="34" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        {/* Active blinking cursor */}
        <line x1="46" y1="44" x2="46" y2="52" stroke="#2563eb" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  )
}

// 6. Images to PDF: Photo thumbnails stacking into a unified PDF document
function ImagesToPdfGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="img-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {/* Back Photo Thumbnail 1 */}
      <g transform="translate(38, 22) rotate(-10)">
        <rect x="0" y="0" width="70" height="58" rx="8" fill="url(#img-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.38" />
        {/* Landscape mountain & sun */}
        <circle cx="50" cy="18" r="5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
        <path d="M 8 46 L 24 26 L 38 42 L 52 30 L 62 46 Z" fill="currentColor" fillOpacity="0.3" />
      </g>

      {/* Back Photo Thumbnail 2 */}
      <g transform="translate(104, 20) rotate(8)">
        <rect x="0" y="0" width="68" height="58" rx="8" fill="url(#img-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.38" />
        {/* Sunrise landscape */}
        <circle cx="20" cy="18" r="4.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
        <path d="M 8 46 L 26 30 L 40 44 L 60 28 L 62 46 Z" fill="currentColor" fillOpacity="0.3" />
      </g>

      {/* Combined Front PDF Document */}
      <g transform="translate(62, 48)">
        <rect x="0" y="0" width="94" height="106" rx="11" fill="url(#img-card-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.48" />
        {/* PDF Badge */}
        <rect x="12" y="12" width="24" height="11" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="1" />
        <text x="24" y="20" fill="#ffffff" fontSize="7" fontWeight="bold" textAnchor="middle" fontFamily="system-ui, sans-serif">PDF</text>
        <rect x="42" y="14" width="40" height="6" rx="3" fill="currentColor" fillOpacity="0.5" />

        {/* Embedded Photo Frame Inside PDF */}
        <g transform="translate(12, 32)">
          <rect x="0" y="0" width="70" height="44" rx="6" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.3" />
          <circle cx="52" cy="14" r="4.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
          <path d="M 6 36 L 24 18 L 40 32 L 52 22 L 64 36 Z" fill="currentColor" fillOpacity="0.32" />
        </g>

        {/* Caption lines */}
        <rect x="12" y="84" width="70" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="12" y="92" width="50" height="4" rx="2" fill="currentColor" fillOpacity="0.3" />
      </g>
    </svg>
  )
}

// 7. Scan Document: Document framed under optical viewfinder brackets with scanner beam sweep
function ScanDocumentGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 210 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="scan-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id="scan-laser-glow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0" />
          <stop offset="30%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0.9" />
          <stop offset="70%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="1" />
          <stop offset="100%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g transform="rotate(-5 110 85)">
        {/* Document under scan */}
        <rect x="42" y="20" width="118" height="128" rx="10" fill="url(#scan-card-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        {/* Header */}
        <rect x="54" y="34" width="22" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="1" />
        <rect x="82" y="36" width="54" height="6" rx="3" fill="currentColor" fillOpacity="0.5" />
        {/* Document paragraphs */}
        <rect x="54" y="52" width="94" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="54" y="60" width="86" height="4" rx="2" fill="currentColor" fillOpacity="0.32" />
        <rect x="54" y="68" width="90" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="54" y="90" width="92" height="4" rx="2" fill="currentColor" fillOpacity="0.35" />
        <rect x="54" y="98" width="76" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="54" y="106" width="82" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />

        {/* Viewfinder Target Brackets */}
        <g stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round">
          {/* Top-Left */}
          <path d="M 34 34 L 34 24 L 44 24" />
          {/* Top-Right */}
          <path d="M 158 24 L 168 24 L 168 34" />
          {/* Bottom-Left */}
          <path d="M 34 134 L 34 144 L 44 144" />
          {/* Bottom-Right */}
          <path d="M 158 144 L 168 144 L 168 134" />
        </g>

        {/* Optical Scanning Laser Line */}
        <g transform="translate(32, 76)">
          <line x1="0" y1="0" x2="138" y2="0" stroke="url(#scan-laser-glow)" strokeWidth="3" />
          {/* Laser ambient highlight wash */}
          <rect x="0" y="-8" width="138" height="8" fill="var(--tool-accent, #dd626c)" fillOpacity="0.14" />
        </g>
      </g>
    </svg>
  )
}

// 8. PDF Workflow Builder: Flowchart pipeline with nodes, cables, and transform actions
function WorkflowBuilderGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="wf-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-4 110 85)">
        <rect x="24" y="24" width="62" height="48" rx="8" fill="url(#wf-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" />
        <rect x="32" y="34" width="16" height="5" rx="2" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
        <rect x="32" y="44" width="38" height="3" rx="1.5" fill="currentColor" fillOpacity="0.3" />
        <rect x="32" y="51" width="28" height="3" rx="1.5" fill="currentColor" fillOpacity="0.25" />

        <path d="M 86 48 C 104 48, 102 85, 120 85" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3 2" strokeOpacity="0.5" />
        <circle cx="103" cy="66" r="3" fill="var(--tool-accent, #dd626c)" />

        <rect x="120" y="60" width="66" height="50" rx="8" fill="url(#wf-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" />
        <circle cx="138" cy="85" r="9" fill="var(--tool-accent, #dd626c)" fillOpacity="0.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.2" />
        <path d="M 135 85 L 137 87 L 142 82" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="152" y="78" width="26" height="4" rx="2" fill="currentColor" fillOpacity="0.45" />
        <rect x="152" y="86" width="18" height="3" rx="1.5" fill="currentColor" fillOpacity="0.3" />

        <rect x="44" y="96" width="60" height="46" rx="8" fill="url(#wf-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" />
        <rect x="54" y="106" width="22" height="5" rx="2" fill="currentColor" fillOpacity="0.5" />
        <rect x="54" y="116" width="40" height="3" rx="1.5" fill="currentColor" fillOpacity="0.3" />
        <rect x="54" y="123" width="30" height="3" rx="1.5" fill="currentColor" fillOpacity="0.25" />

        <path d="M 55 72 L 55 96" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.6" strokeOpacity="0.7" />
        <polygon points="52,94 58,94 55,98" fill="var(--tool-accent, #dd626c)" />
      </g>
    </svg>
  )
}

// 9. Document to PDF: Office doc transforming into PDF with red tab
function DocToPdfGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="doc-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-6 110 85)">
        <g transform="translate(20, 24)">
          <rect x="0" y="0" width="76" height="102" rx="9" fill="url(#doc-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.35" />
          <rect x="10" y="14" width="24" height="7" rx="2" fill="currentColor" fillOpacity="0.4" />
          <rect x="10" y="28" width="56" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.3" />
          <rect x="10" y="36" width="48" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.25" />
          <rect x="10" y="44" width="52" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.25" />
          <rect x="10" y="60" width="56" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.2" />
          <rect x="10" y="68" width="40" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.2" />
        </g>

        <g transform="translate(90, 64)">
          <path d="M 0 16 C 10 4, 20 4, 30 14" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round" />
          <polygon points="26,17 32,15 31,9" fill="var(--tool-accent, #dd626c)" />
          <circle cx="15" cy="8" r="2" fill="var(--tool-accent, #dd626c)" />
        </g>

        <g transform="translate(116, 36) rotate(6)">
          <rect x="0" y="0" width="78" height="104" rx="9" fill="url(#doc-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
          <rect x="10" y="14" width="30" height="12" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
          <path d="M 16 23 L 16 17 M 16 17 L 20 17 C 21.5 17 22.5 18 22.5 19 C 22.5 20 21.5 21 20 21 L 16 21" stroke="white" strokeWidth="1.2" strokeLinecap="round" />
          <rect x="10" y="34" width="58" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.4" />
          <rect x="10" y="42" width="50" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.32" />
          <rect x="10" y="50" width="54" height="3.5" rx="1.5" fill="currentColor" fillOpacity="0.28" />
        </g>
      </g>
    </svg>
  )
}

// 10. Protect PDF: Sheet with padlock and security crest
function ProtectPdfGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="protect-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="34" y="18" width="124" height="132" rx="12" fill="url(#protect-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
        <rect x="48" y="34" width="28" height="9" rx="2.5" fill="currentColor" fillOpacity="0.4" />
        <rect x="82" y="35" width="52" height="7" rx="2.5" fill="currentColor" fillOpacity="0.25" />
        <rect x="48" y="52" width="96" height="4" rx="2" fill="currentColor" fillOpacity="0.3" />
        <rect x="48" y="60" width="86" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="48" y="68" width="92" height="4" rx="2" fill="currentColor" fillOpacity="0.22" />

        <g transform="translate(100, 72)">
          <path d="M 30 0 L 56 8 C 56 32, 30 46, 30 46 C 30 46, 4 32, 4 8 Z" fill="var(--tool-accent, #dd626c)" fillOpacity="0.16" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.6" strokeOpacity="0.75" />
          <path d="M 23 18 L 23 13 C 23 9.5 26 7 30 7 C 34 7 37 9.5 37 13 L 37 18" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="20" y="18" width="20" height="16" rx="4" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
          <circle cx="30" cy="24" r="2.2" fill="white" />
          <path d="M 29 25 L 31 25 L 31.5 29 L 28.5 29 Z" fill="white" />
        </g>
      </g>
    </svg>
  )
}

// 11. Redact PDF: Sheet with black censor marker bars and restricted stamp
function RedactPdfGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="redact-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="36" y="16" width="128" height="136" rx="12" fill="url(#redact-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
        <rect x="50" y="32" width="26" height="10" rx="3" fill="currentColor" fillOpacity="0.4" />
        <rect x="82" y="34" width="56" height="6" rx="3" fill="currentColor" fillOpacity="0.3" />

        <rect x="50" y="52" width="24" height="7" rx="2" fill="currentColor" fillOpacity="0.3" />
        <rect x="78" y="50" width="58" height="11" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />

        <rect x="50" y="68" width="98" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="50" y="76" width="88" height="4" rx="2" fill="currentColor" fillOpacity="0.2" />

        <rect x="50" y="88" width="78" height="11" rx="3" fill="currentColor" fillOpacity="0.85" />

        <rect x="50" y="106" width="48" height="11" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
        <rect x="104" y="108" width="44" height="7" rx="2" fill="currentColor" fillOpacity="0.3" />

        <g transform="translate(112, 120) rotate(-10)">
          <rect x="0" y="0" width="46" height="18" rx="4" fill="none" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.6" strokeDasharray="3 1" />
          <rect x="6" y="6" width="34" height="6" rx="2" fill="var(--tool-accent, #dd626c)" fillOpacity="0.8" />
        </g>
      </g>
    </svg>
  )
}

// 12. Summarize PDF: Document condensed into bullet insight cards with AI sparkles
function SummarizePdfGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="sum-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="24" y="24" width="76" height="110" rx="10" fill="url(#sum-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.35" />
        <rect x="34" y="38" width="20" height="6" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="34" y="50" width="56" height="3" rx="1.5" fill="currentColor" fillOpacity="0.25" />
        <rect x="34" y="57" width="50" height="3" rx="1.5" fill="currentColor" fillOpacity="0.25" />
        <rect x="34" y="64" width="54" height="3" rx="1.5" fill="currentColor" fillOpacity="0.25" />
        <rect x="34" y="74" width="56" height="3" rx="1.5" fill="currentColor" fillOpacity="0.2" />
        <rect x="34" y="81" width="46" height="3" rx="1.5" fill="currentColor" fillOpacity="0.2" />
        <rect x="34" y="88" width="52" height="3" rx="1.5" fill="currentColor" fillOpacity="0.2" />

        <g transform="translate(108, 30) rotate(5)">
          <rect x="0" y="0" width="84" height="96" rx="10" fill="url(#sum-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.5" />
          <rect x="10" y="14" width="26" height="8" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
          <circle cx="14" cy="34" r="3" fill="var(--tool-accent, #dd626c)" />
          <rect x="22" y="32" width="52" height="4" rx="2" fill="currentColor" fillOpacity="0.45" />
          <circle cx="14" cy="48" r="3" fill="var(--tool-accent, #dd626c)" />
          <rect x="22" y="46" width="46" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
          <circle cx="14" cy="62" r="3" fill="var(--tool-accent, #dd626c)" />
          <rect x="22" y="60" width="50" height="4" rx="2" fill="currentColor" fillOpacity="0.35" />
        </g>

        <g transform="translate(98, 20)">
          <path d="M 12 0 Q 12 12 24 12 Q 12 12 12 24 Q 12 12 0 12 Q 12 12 12 0 Z" fill="var(--tool-accent, #dd626c)" />
        </g>
        <g transform="translate(178, 96) scale(0.65)">
          <path d="M 12 0 Q 12 12 24 12 Q 12 12 12 24 Q 12 12 0 12 Q 12 12 12 0 Z" fill="var(--tool-accent, #dd626c)" />
        </g>
      </g>
    </svg>
  )
}

// 13. Ask your PDF: Document with highlight beam and conversational bubble
function AskPdfGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="ask-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="28" y="18" width="118" height="130" rx="11" fill="url(#ask-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.4" />
        <rect x="40" y="32" width="24" height="8" rx="2.5" fill="currentColor" fillOpacity="0.4" />
        <rect x="40" y="48" width="88" height="4" rx="2" fill="currentColor" fillOpacity="0.3" />
        <rect x="40" y="58" width="70" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.25" stroke="var(--tool-accent, #dd626c)" strokeWidth="1" strokeOpacity="0.8" />
        <rect x="44" y="61" width="62" height="4" rx="2" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
        <rect x="40" y="76" width="94" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="40" y="86" width="82" height="4" rx="2" fill="currentColor" fillOpacity="0.2" />

        <g transform="translate(98, 80)">
          <rect x="0" y="0" width="86" height="54" rx="10" fill="#18181b" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.6" />
          <path d="M 12 54 L 6 62 L 20 54 Z" fill="#18181b" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.6" />
          <circle cx="16" cy="18" r="5" fill="var(--tool-accent, #dd626c)" />
          <rect x="28" y="15" width="46" height="6" rx="3" fill="white" fillOpacity="0.9" />
          <rect x="14" y="30" width="60" height="4" rx="2" fill="white" fillOpacity="0.6" />
          <rect x="14" y="38" width="44" height="4" rx="2" fill="white" fillOpacity="0.4" />
        </g>
      </g>
    </svg>
  )
}

// 14. Create Invoice: Ledger table lines with total banner
function InvoiceGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="inv-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="36" y="16" width="128" height="136" rx="11" fill="url(#inv-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
        <rect x="48" y="30" width="32" height="10" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
        <rect x="118" y="32" width="34" height="6" rx="2.5" fill="currentColor" fillOpacity="0.3" />
        <rect x="48" y="48" width="104" height="52" rx="4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.3" />
        <line x1="48" y1="62" x2="152" y2="62" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
        <line x1="48" y1="76" x2="152" y2="76" stroke="currentColor" strokeWidth="1" strokeOpacity="0.2" />
        <line x1="48" y1="88" x2="152" y2="88" stroke="currentColor" strokeWidth="1" strokeOpacity="0.2" />
        <rect x="54" y="53" width="36" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="130" y="53" width="16" height="4" rx="2" fill="currentColor" fillOpacity="0.4" />
        <rect x="54" y="67" width="48" height="4" rx="2" fill="currentColor" fillOpacity="0.3" />
        <rect x="130" y="67" width="16" height="4" rx="2" fill="currentColor" fillOpacity="0.3" />
        <rect x="54" y="80" width="40" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
        <rect x="130" y="80" width="16" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
        <g transform="translate(92, 108)">
          <rect x="0" y="0" width="60" height="22" rx="6" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
          <path d="M 8 11 L 18 11 M 13 6 L 13 16" stroke="white" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="24" y="8" width="28" height="6" rx="2" fill="white" />
        </g>
      </g>
    </svg>
  )
}

// 15. Share for Review: Document with collaborator avatars and comment pin
function ShareReviewGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="share-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="34" y="20" width="124" height="130" rx="11" fill="url(#share-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.4" />
        <rect x="46" y="34" width="24" height="8" rx="2.5" fill="currentColor" fillOpacity="0.4" />
        <rect x="46" y="48" width="86" height="4" rx="2" fill="currentColor" fillOpacity="0.28" />
        <rect x="46" y="56" width="76" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />
        <rect x="46" y="64" width="80" height="4" rx="2" fill="currentColor" fillOpacity="0.24" />

        <g transform="translate(98, 48)">
          <rect x="0" y="0" width="66" height="34" rx="8" fill="#18181b" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />
          <path d="M 8 34 L 4 40 L 14 34 Z" fill="#18181b" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />
          <circle cx="12" cy="14" r="5" fill="var(--tool-accent, #dd626c)" />
          <rect x="22" y="12" width="36" height="4" rx="2" fill="white" />
          <rect x="12" y="22" width="46" height="3.5" rx="1.5" fill="white" fillOpacity="0.6" />
        </g>

        <g transform="translate(46, 96)">
          <circle cx="14" cy="14" r="12" fill="var(--tool-accent, #dd626c)" fillOpacity="0.2" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />
          <circle cx="14" cy="11" r="4" fill="var(--tool-accent, #dd626c)" />
          <path d="M 7 21 C 7 17, 21 17, 21 21" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.5" />

          <circle cx="36" cy="14" r="12" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.4" />
          <circle cx="36" cy="11" r="4" fill="currentColor" fillOpacity="0.5" />
          <path d="M 29 21 C 29 17, 43 17, 43 21" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.5" />

          <circle cx="58" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeOpacity="0.4" />
          <path d="M 54 14 L 62 14 M 58 10 L 58 18" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}

// 16. P2P File Share: Two peer devices with encrypted wireless bridge
function P2PShareGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="p2p-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-4 110 85)">
        <g transform="translate(18, 48)">
          <rect x="0" y="0" width="60" height="42" rx="6" fill="url(#p2p-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" />
          <rect x="6" y="6" width="48" height="28" rx="3" fill="currentColor" fillOpacity="0.1" />
          <rect x="12" y="14" width="22" height="4" rx="2" fill="currentColor" fillOpacity="0.35" />
          <path d="M -6 42 L 66 42 L 58 46 L 2 46 Z" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1" strokeOpacity="0.3" />
        </g>

        <g transform="translate(80, 52)">
          <path d="M 4 22 C 20 8, 36 8, 52 22" stroke="var(--tool-accent, #dd626c)" strokeWidth="2" strokeDasharray="3 2" />
          <g transform="translate(20, 2)">
            <rect x="0" y="0" width="16" height="18" rx="3" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
            <path d="M 4 5 L 12 5 M 4 9 L 12 9 M 4 13 L 9 13" stroke="white" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        </g>

        <g transform="translate(136, 42)">
          <rect x="0" y="0" width="40" height="66" rx="8" fill="url(#p2p-surface)" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" />
          <rect x="5" y="8" width="30" height="46" rx="4" fill="currentColor" fillOpacity="0.1" />
          <circle cx="20" cy="60" r="2" fill="currentColor" fillOpacity="0.4" />
          <rect x="10" y="16" width="16" height="4" rx="2" fill="var(--tool-accent, #dd626c)" fillOpacity="0.9" />
          <rect x="10" y="24" width="20" height="3" rx="1.5" fill="currentColor" fillOpacity="0.3" />
        </g>
      </g>
    </svg>
  )
}

// 17. Collab Whiteboard: Drawing canvas with bezier curve, sticky note, and pen
function WhiteboardGraphic({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className={className ?? "h-full w-full"} aria-hidden="true">
      <defs>
        <linearGradient id="wb-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <g transform="rotate(-5 110 85)">
        <rect x="30" y="18" width="134" height="132" rx="12" fill="url(#wb-surface)" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.4" />
        <circle cx="52" cy="40" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="82" cy="40" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="112" cy="40" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="142" cy="40" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="52" cy="68" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="82" cy="68" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="112" cy="68" r="1.5" fill="currentColor" fillOpacity="0.25" />
        <circle cx="142" cy="68" r="1.5" fill="currentColor" fillOpacity="0.25" />

        <path d="M 48 94 C 64 68, 86 112, 114 82 C 126 68, 142 80, 148 74" stroke="var(--tool-accent, #dd626c)" strokeWidth="2.2" strokeLinecap="round" />

        <g transform="translate(108, 32) rotate(6)">
          <rect x="0" y="0" width="38" height="38" rx="4" fill="var(--tool-accent, #dd626c)" fillOpacity="0.18" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.2" strokeOpacity="0.7" />
          <rect x="6" y="10" width="26" height="3" rx="1.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.8" />
          <rect x="6" y="16" width="20" height="3" rx="1.5" fill="currentColor" fillOpacity="0.4" />
          <rect x="6" y="22" width="22" height="3" rx="1.5" fill="currentColor" fillOpacity="0.3" />
        </g>

        <g transform="translate(144, 52) rotate(40)">
          <rect x="0" y="0" width="8" height="36" rx="2" fill="currentColor" fillOpacity="0.75" />
          <polygon points="0,36 8,36 4,44" fill="var(--tool-accent, #dd626c)" />
          <circle cx="4" cy="45" r="1.5" fill="var(--tool-accent, #dd626c)" />
        </g>
      </g>
    </svg>
  )
}

// 18. Universal Tool Graphic: Beautiful fallback for any tool with its icon
function UniversalToolGraphic({
  icon: Icon,
  className,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  className?: string
}) {
  return (
    <div className={`relative flex items-center justify-center ${className ?? "h-full w-full"}`}>
      <svg viewBox="0 0 210 170" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="univ-surface" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        <g transform="rotate(-6 110 85)">
          <rect x="36" y="18" width="126" height="132" rx="12" fill="url(#univ-surface)" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
          <path d="M 142 18 L 162 38 L 148 38 C 145 38 142 35 142 32 Z" fill="currentColor" fillOpacity="0.25" />
          <path d="M 142 18 L 162 38" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.45" />
          <rect x="50" y="34" width="24" height="9" rx="2.5" fill="var(--tool-accent, #dd626c)" fillOpacity="0.95" />
          <rect x="80" y="36" width="50" height="5" rx="2.5" fill="currentColor" fillOpacity="0.35" />
          <rect x="50" y="52" width="96" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />
          <rect x="50" y="60" width="84" height="4" rx="2" fill="currentColor" fillOpacity="0.2" />
          <rect x="50" y="68" width="90" height="4" rx="2" fill="currentColor" fillOpacity="0.18" />
          <circle cx="106" cy="100" r="26" fill="var(--tool-accent, #dd626c)" fillOpacity="0.12" stroke="var(--tool-accent, #dd626c)" strokeWidth="1.4" strokeDasharray="3 2" />
        </g>
      </svg>
      <div className="absolute top-[54%] left-[49%] -translate-x-1/2 -translate-y-1/2 flex items-center justify-center text-[var(--tool-accent)] pointer-events-none">
        <Icon className="size-7" strokeWidth={1.8} />
      </div>
    </div>
  )
}

"use client"

import * as React from "react"

export function SignatureCardGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 340 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className ?? "h-full w-full"}
      aria-hidden="true"
    >
      <defs>
        {/* Soft card surface gradient */}
        <linearGradient id="sig-card-surface" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="60%" stopColor="currentColor" stopOpacity="0.08" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
        </linearGradient>

        {/* Vibrant crimson signature gradient */}
        <linearGradient id="sig-crimson-stroke" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--tool-accent, #dd626c)" />
          <stop offset="50%" stopColor="var(--tool-accent, #dd626c)" />
          <stop offset="100%" stopColor="var(--tool-accent, #dd626c)" />
        </linearGradient>

        {/* Glow at the pen nib contact point */}
        <radialGradient id="sig-nib-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0.9" />
          <stop offset="50%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--tool-accent, #dd626c)" stopOpacity="0" />
        </radialGradient>

        {/* Stylus barrel metallic gradient */}
        <linearGradient id="sig-pen-barrel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f5f5f7" />
          <stop offset="40%" stopColor="#d2d2d7" />
          <stop offset="100%" stopColor="#8e8e93" />
        </linearGradient>
      </defs>

      {/* Decorative ambient tilted document representing PDF editing & signing */}
      <g transform="rotate(-6 185 145)">
        {/* Document drop shadow / back layer */}
        <rect
          x="72"
          y="22"
          width="196"
          height="246"
          rx="16"
          fill="currentColor"
          fillOpacity="0.06"
        />

        {/* Main PDF document sheet */}
        <rect
          x="68"
          y="18"
          width="196"
          height="246"
          rx="16"
          fill="url(#sig-card-surface)"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeOpacity="0.45"
        />

        {/* Top-right subtle folded corner */}
        <path
          d="M 238 18 L 264 44 L 246 44 C 241.5 44 238 40.5 238 36 Z"
          fill="currentColor"
          fillOpacity="0.28"
        />
        <path
          d="M 238 18 L 264 44"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeOpacity="0.48"
        />

        {/* Document Header: Mini PDF tag + title lines */}
        <g transform="translate(84, 34)">
          {/* PDF badge */}
          <rect
            x="0"
            y="0"
            width="30"
            height="15"
            rx="4"
            fill="var(--tool-accent, #dd626c)"
            fillOpacity="0.9"
          />
          <text
            x="15"
            y="11"
            fill="#ffffff"
            fontSize="8"
            fontWeight="bold"
            letterSpacing="0.5"
            textAnchor="middle"
            fontFamily="system-ui, sans-serif"
          >
            PDF
          </text>

          {/* Title bar */}
          <rect
            x="38"
            y="3"
            width="82"
            height="8"
            rx="4"
            fill="currentColor"
            fillOpacity="0.45"
          />
          {/* Subtitle bar */}
          <rect
            x="38"
            y="14"
            width="52"
            height="4"
            rx="2"
            fill="currentColor"
            fillOpacity="0.2"
          />
        </g>

        {/* Document skeleton body rows */}
        <g transform="translate(84, 68)">
          <rect x="0" y="0" width="160" height="4.5" rx="2.25" fill="currentColor" fillOpacity="0.24" />
          <rect x="0" y="10" width="144" height="4.5" rx="2.25" fill="currentColor" fillOpacity="0.18" />
          <rect x="0" y="20" width="152" height="4.5" rx="2.25" fill="currentColor" fillOpacity="0.18" />
          <rect x="0" y="30" width="98" height="4.5" rx="2.25" fill="currentColor" fillOpacity="0.14" />
        </g>

        {/* "Edit PDF" Visual: Active annotation & editing bounding box */}
        <g transform="translate(80, 118)">
          {/* Edit selection rectangle */}
          <rect
            x="0"
            y="0"
            width="142"
            height="26"
            rx="5"
            fill="var(--tool-accent, #dd626c)"
            fillOpacity="0.08"
            stroke="var(--tool-accent, #dd626c)"
            strokeWidth="1.2"
            strokeDasharray="4 2.5"
          />

          {/* Corner anchor handles */}
          <circle cx="0" cy="0" r="2.5" fill="var(--tool-accent, #dd626c)" />
          <circle cx="142" cy="0" r="2.5" fill="var(--tool-accent, #dd626c)" />
          <circle cx="0" cy="26" r="2.5" fill="var(--tool-accent, #dd626c)" />
          <circle cx="142" cy="26" r="2.5" fill="var(--tool-accent, #dd626c)" />

          {/* Content inside selection */}
          <rect x="10" y="10" width="76" height="5" rx="2.5" fill="currentColor" fillOpacity="0.6" />

          {/* Active text blinking cursor */}
          <line
            x1="92"
            y1="7"
            x2="92"
            y2="19"
            stroke="var(--tool-accent, #dd626c)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>

        {/* Divider above signature block */}
        <line
          x1="84"
          y1="160"
          x2="244"
          y2="160"
          stroke="currentColor"
          strokeOpacity="0.14"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Signature section */}
        <g transform="translate(84, 172)">
          {/* "Sign here" prompt */}
          <rect x="0" y="0" width="46" height="4" rx="2" fill="currentColor" fillOpacity="0.25" />

          {/* Signature baseline guide */}
          <line
            x1="0"
            y1="40"
            x2="158"
            y2="40"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="1"
          />

          {/* "X" signing mark */}
          <path
            d="M 2 34 L 8 40 M 8 34 L 2 40"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="1.2"
          />

          {/* Flowing handwritten cursive signature */}
          <path
            d="M 16 36
               C 22 20, 30 6, 38 12
               C 44 18, 38 42, 50 38
               C 60 34, 64 22, 72 20
               C 80 18, 76 38, 88 36
               C 98 34, 106 18, 116 16
               C 126 14, 122 36, 134 32
               C 142 30, 152 20, 160 10"
            fill="none"
            stroke="url(#sig-crimson-stroke)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Signature underline flourish sweep */}
          <path
            d="M 28 46
               C 60 50, 110 49, 154 39"
            fill="none"
            stroke="url(#sig-crimson-stroke)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Verified green/crimson mini stamp */}
          <g transform="translate(136, 2)">
            <circle
              cx="10"
              cy="10"
              r="10"
              fill="var(--tool-accent, #dd626c)"
              fillOpacity="0.12"
              stroke="var(--tool-accent, #dd626c)"
              strokeWidth="1"
              strokeDasharray="2 1.5"
            />
            <path
              d="M 6.5 10 L 9 12.5 L 14 7.5"
              fill="none"
              stroke="var(--tool-accent, #dd626c)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </g>

      {/* Modern floating stylus / pen nib drawing the signature */}
      <g transform="translate(242, 172) rotate(-42)">
        {/* Ambient glow at pen contact tip */}
        <circle cx="0" cy="0" r="14" fill="url(#sig-nib-glow)" />
        <circle cx="0" cy="0" r="2.5" fill="#ffffff" />

        {/* Pen metallic nib */}
        <path
          d="M 0 0
             L -6 -14
             C -6 -17, -4 -19, -1 -19
             L 1 -19
             C 4 -19, 6 -17, 6 -14
             Z"
          fill="url(#sig-pen-barrel)"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeOpacity="0.3"
        />

        {/* Nib slit */}
        <line x1="0" y1="0" x2="0" y2="-10" stroke="#1c1c1e" strokeWidth="0.7" />
        <circle cx="0" cy="-10" r="1" fill="#1c1c1e" />

        {/* Pen barrel / body extending up */}
        <rect
          x="-5"
          y="-58"
          width="10"
          height="39"
          rx="2"
          fill="url(#sig-pen-barrel)"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeOpacity="0.2"
        />

        {/* Ring band accent */}
        <rect
          x="-5.5"
          y="-22"
          width="11"
          height="3"
          rx="0.5"
          fill="var(--tool-accent, #dd626c)"
          opacity="0.9"
        />
      </g>
    </svg>
  )
}

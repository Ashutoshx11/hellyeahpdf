import type { FrameId } from "../model/frames"

/** Small line drawings of each frame for the picker; our own generic shapes. */
export function FrameIcon({ frame, className = "h-6 w-9" }: { frame: FrameId; className?: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }
  return (
    <svg viewBox="0 0 40 28" className={className} aria-hidden="true">
      {frame === "phone" && <><rect x="14" y="2" width="12" height="24" rx="3" {...common} /><rect x="18" y="4" width="4" height="1.4" rx="0.7" fill="currentColor" /></>}
      {frame === "tablet" && <><rect x="10" y="2.5" width="20" height="23" rx="2.5" {...common} /><circle cx="20" cy="4.6" r="0.6" fill="currentColor" /></>}
      {frame === "laptop" && <><rect x="8" y="4" width="24" height="15" rx="1.6" {...common} /><path d="M4 21.5h32l-1.5 2H5.5z" {...common} /></>}
      {frame === "monitor" && <><rect x="5" y="3" width="30" height="17" rx="1.2" {...common} /><path d="M18 20v4M23 20v4M14 25h12" {...common} /></>}
      {(frame === "browser-light" || frame === "browser-dark") && (
        <>
          <rect x="4" y="4" width="32" height="20" rx="2.4" {...common} fill={frame === "browser-dark" ? "currentColor" : "none"} fillOpacity={frame === "browser-dark" ? 0.25 : 0} />
          <path d="M4 9h32" {...common} />
          <circle cx="7" cy="6.5" r="0.7" fill="currentColor" /><circle cx="9.3" cy="6.5" r="0.7" fill="currentColor" /><circle cx="11.6" cy="6.5" r="0.7" fill="currentColor" />
          <rect x="15" y="5.6" width="12" height="1.8" rx="0.9" fill="currentColor" opacity="0.5" />
        </>
      )}
      {frame === "card" && <><rect x="6" y="5" width="28" height="18" rx="3" {...common} /><path d="M10 18l5-5 4 4 3-3 5 5" {...common} /></>}
    </svg>
  )
}

export function CornerDecorator({ isOpen = true }: { isOpen?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
      <div
        className={`fixed top-0 right-0 transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] ${
          isOpen ? "md:translate-y-0 md:opacity-100" : "md:-translate-y-16 md:opacity-0"
        } -translate-y-[140px] opacity-0 md:opacity-100`}
      >
        <div className="corner-gradient absolute top-3.5 h-32 w-full origin-top">
          <svg
            className="absolute -right-8 h-9 origin-top-left skew-x-[30deg] overflow-visible"
            viewBox="0 0 128 32"
            aria-hidden="true"
          >
            <line
              stroke="var(--corner-fade)"
              strokeWidth="2"
              shapeRendering="optimizeQuality"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              x1="1"
              y1="0"
              x2="128"
              y2="0"
            />
            <path
              stroke="var(--chat-border)"
              fill="var(--corner-solid)"
              shapeRendering="optimizeQuality"
              strokeWidth="1"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              d="M0,0c5.9,0,10.7,4.8,10.7,10.7v10.7c0,5.9,4.8,10.7,10.7,10.7H128V0"
            />
          </svg>
        </div>
      </div>
    </div>
  )
}

// The notch is drawn 32 units tall and shown 36px tall, so one unit is 1.125px.
const SCALE = 36 / 32
// Room the curve, the slant and the off-screen overhang take beyond the controls themselves.
const EXTRA = 86
const DEFAULT_CONTROLS = 58

/**
 * The tab cut into the page's top-right corner that the theme, settings and star buttons sit in. It grows with
 * `controlsWidth` so every button stays inside it.
 */
export function CornerDecorator({ isOpen = true, controlsWidth = DEFAULT_CONTROLS }: { isOpen?: boolean; controlsWidth?: number }) {
  const width = Math.round(controlsWidth + EXTRA)
  const units = width / SCALE
  return (
    <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
      <div
        className={`fixed top-0 right-0 transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] ${
          isOpen ? "dock:translate-y-0 dock:opacity-100" : "dock:-translate-y-16 dock:opacity-0"
        } -translate-y-[140px] opacity-0 dock:opacity-100`}
      >
        <div className="corner-gradient absolute top-3.5 h-32 w-full origin-top">
          <svg
            className="absolute -right-8 h-9 origin-top-left skew-x-[30deg] overflow-visible"
            style={{ width }}
            viewBox={`0 0 ${units} 32`}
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
              x2={units}
              y2="0"
            />
            <path
              stroke="var(--chat-border)"
              fill="var(--corner-solid)"
              shapeRendering="optimizeQuality"
              strokeWidth="1"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              d={`M0,0c5.9,0,10.7,4.8,10.7,10.7v10.7c0,5.9,4.8,10.7,10.7,10.7H${units}V0`}
            />
          </svg>
        </div>
      </div>
    </div>
  )
}

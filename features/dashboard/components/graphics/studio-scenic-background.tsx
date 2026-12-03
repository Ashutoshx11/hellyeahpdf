import type * as React from "react"

/**
 * Home hero backdrop: a calm mountain lake at dusk with the studios floating over it as a quiet constellation
 * (a page, a photo, a film frame, a waveform), joined by workflow links. Pure SVG; colours come from
 * currentColor and the `.studio-scenic-*` rules in globals.css, so it follows light and dark themes.
 */
export function StudioScenicBackground() {
  return (
    <div className="studio-scenic-scene size-full" aria-hidden="true">
      <svg className="studio-scenic-svg" viewBox="0 0 1440 450" preserveAspectRatio="xMaxYMin slice" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
        <defs>
          <linearGradient id="studio-scenic-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="studio-scenic-stop-clear" />
            <stop offset="1" className="studio-scenic-stop-haze" />
          </linearGradient>
          <radialGradient id="studio-scenic-mist">
            <stop offset="0" className="studio-scenic-stop-mist" />
            <stop offset="1" className="studio-scenic-stop-mist" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="studio-scenic-depth" x1="0" y1="0" x2="0" y2="1">
            <stop offset=".67" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity=".15" />
          </linearGradient>
          <radialGradient id="studio-scenic-sun">
            <stop offset="0" className="studio-scenic-stop-sun" />
            <stop offset="1" className="studio-scenic-stop-sun" stopOpacity="0" />
          </radialGradient>
          <pattern id="studio-scenic-ripples" width="48" height="7" patternUnits="userSpaceOnUse">
            <rect width="48" height="3.6" fill="#fff" />
          </pattern>
          <mask id="studio-scenic-water" maskUnits="userSpaceOnUse" x="0" y="300" width="1440" height="150">
            <rect y="300" width="1440" height="150" fill="url(#studio-scenic-ripples)" />
            <rect y="300" width="1440" height="150" fill="url(#studio-scenic-depth)" style={{ mixBlendMode: "multiply" }} />
          </mask>
        </defs>

        <rect width="1440" height="302" fill="url(#studio-scenic-sky)" />
        <circle className="studio-scenic-breathe" cx="1080" cy="228" r="170" fill="url(#studio-scenic-sun)" />
        <circle className="studio-scenic-sun" cx="1080" cy="226" r="34" />
        <Stars />

        <g id="studio-scenic-land">
          <path className="studio-scenic-far" d={`M0 303${far}V303Z`} />
          <path className="studio-scenic-ridge" d={`M${far.slice(1)}`} />
          <path className="studio-scenic-mid" d={`M0 303${mid}V303Z`} />
          <path className="studio-scenic-near" d={`M250 304C420 293 640 289 900 299V304ZM1168 304C1262 298 1350 273 1440 259V304Z${trees}`} />
        </g>
        <ellipse className="studio-scenic-mist" cx="640" cy="290" rx="440" ry="30" fill="url(#studio-scenic-mist)" />
        <ellipse className="studio-scenic-mist" cx="1180" cy="282" rx="320" ry="26" fill="url(#studio-scenic-mist)" />

        <rect className="studio-scenic-lake" y="301" width="1440" height="149" />
        <g mask="url(#studio-scenic-water)" opacity=".34">
          <use href="#studio-scenic-land" transform="matrix(1 0 0 -.6 0 483)" />
        </g>
        <ellipse className="studio-scenic-breathe" cx="1080" cy="318" rx="120" ry="22" fill="url(#studio-scenic-sun)" />
        {[58, 40, 64, 30, 46, 22, 34, 14, 24, 10].map((w, i) => (
          <rect key={i} className="studio-scenic-accent" x={1080 - w / 2 + ((i * 7) % 5) - 2} y={305 + i * 8.5} width={w} height="1.6" rx=".8" opacity={0.42 - i * 0.035} />
        ))}

        {/* Scaled toward the right edge so the objects clear the headline. */}
        <g transform="translate(158 0) scale(0.89)">
        <g className="studio-scenic-drift">
          <path className="studio-scenic-link" d="M834 176C852 176 850 138 868 138M934 104C956 104 962 80 984 80M1054 116C1076 140 1102 118 1124 128M1218 128C1240 128 1238 72 1260 72" />
          {[[834, 176], [868, 138], [934, 104], [984, 80], [1054, 116], [1124, 128], [1218, 128], [1260, 72]].map(([cx, cy], i) => (
            <circle key={i} className={i === 5 ? "studio-scenic-accent" : "studio-scenic-node"} cx={cx} cy={cy} r="2.6" />
          ))}
          <Float x={786} y={166} delay={-3} duration={10}>
            <rect className="studio-scenic-obj" width="46" height="20" rx="6" />
            <circle className="studio-scenic-accent" cx="11" cy="10" r="3" opacity=".8" />
            <rect className="studio-scenic-ink" x="19" y="8.5" width="19" height="3" rx="1.5" />
          </Float>
          <Float x={870} y={96} rotate={-7} delay={-1} duration={11}>
            <path className="studio-scenic-obj" d="M0 6a6 6 0 0 1 6-6h34l20 20v52a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6z" />
            <path className="studio-scenic-fold" d="M40 0v14a6 6 0 0 0 6 6h14" />
            {[[30, 30], [38, 42], [46, 36], [54, 44], [62, 24]].map(([y, w]) => (
              <rect key={y} className="studio-scenic-ink" x="9" y={y} width={w} height="3" rx="1.5" />
            ))}
            <rect className="studio-scenic-accent" x="9" y="46" width="22" height="3" rx="1.5" opacity=".7" />
          </Float>
          <Float x={986} y={44} rotate={5} delay={-6} duration={13}>
            <rect className="studio-scenic-obj" width="86" height="66" rx="7" />
            <path className="studio-scenic-ink" d="M9 57l22-26 13 14 10-9 23 21z" />
            <circle className="studio-scenic-accent" cx="64" cy="18" r="6" opacity=".75" />
          </Float>
          <Float x={1122} y={104} rotate={-4} delay={-4} duration={12}>
            <rect className="studio-scenic-obj" width="96" height="62" rx="8" />
            {Array.from({ length: 8 }, (_, i) => (
              <g key={i} className="studio-scenic-ink">
                <rect x={8 + i * 11} y="4" width="5" height="3" rx="1" />
                <rect x={8 + i * 11} y="55" width="5" height="3" rx="1" />
              </g>
            ))}
            <rect className="studio-scenic-fold" x="6" y="11" width="84" height="40" rx="3" />
            <path className="studio-scenic-accent" d="M43 23l13 8-13 8z" opacity=".85" />
          </Float>
          <Float x={1262} y={72} delay={-8} duration={9.5}>
            {[6, 12, 20, 14, 28, 40, 24, 44, 32, 18, 34, 26, 14, 22, 10, 16, 8, 5].map((h, i) => (
              <rect key={i} className={i > 6 && i < 11 ? "studio-scenic-accent" : "studio-scenic-ink-strong"} x={i * 7} y={-h / 2} width="3" height={h} rx="1.5" opacity={i > 6 && i < 11 ? 0.8 : undefined} />
            ))}
          </Float>
        </g>
        </g>
      </svg>
    </div>
  )
}

function Float({ x, y, rotate = 0, delay, duration, children }: { x: number; y: number; rotate?: number; delay: number; duration: number; children: React.ReactNode }) {
  return (
    <g className="studio-scenic-float" style={{ animationDelay: `${delay}s`, animationDuration: `${duration}s` }}>
      <g transform={`translate(${x} ${y}) rotate(${rotate})`}>{children}</g>
    </g>
  )
}

function Stars() {
  const stars = [[748, 64], [842, 34], [958, 178], [1104, 26], [1236, 30], [1392, 128], [1186, 200], [904, 22]]
  return (
    <g className="studio-scenic-ink">
      {stars.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={i % 3 ? 1 : 1.5} />)}
    </g>
  )
}

/* Ridges: hand-placed peaks, roughened by seeded midpoint displacement so they read as rock, not zigzag. */
function ridge(keys: number[], seed: number, rough: number) {
  let pts: number[][] = []
  for (let i = 0; i < keys.length; i += 2) pts.push([keys[i], keys[i + 1]])
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let pass = 0; pass < 4; pass++) {
    const next: number[][] = []
    pts.forEach((p, i) => {
      next.push(p)
      const q = pts[i + 1]
      if (q) next.push([(p[0] + q[0]) / 2 + (rand() - 0.5) * (q[0] - p[0]) * 0.3, (p[1] + q[1]) / 2 + (rand() - 0.5) * (q[0] - p[0]) * rough])
    })
    pts = next
  }
  return pts.map(([x, y]) => `L${x.toFixed(0)} ${y.toFixed(1)}`).join("")
}

const far = ridge([0, 244, 130, 222, 250, 190, 330, 204, 426, 160, 518, 198, 602, 184, 700, 212, 792, 168, 862, 140, 934, 182, 1010, 206, 1090, 226, 1172, 196, 1260, 166, 1332, 186, 1440, 172], 11, 0.32)
const mid = ridge([0, 272, 200, 258, 380, 232, 470, 247, 560, 228, 678, 256, 780, 242, 880, 214, 950, 248, 1030, 266, 1120, 272, 1200, 252, 1300, 228, 1440, 218], 29, 0.22)

/* Pine silhouettes along both shores, from a fixed seed so server and client render the same path. */
function pine(x: number, base: number, h: number) {
  const w = h * 0.26
  const p = (dx: number, dy: number) => `${(x + dx * w).toFixed(1)} ${(base - dy * h).toFixed(1)}`
  return `M${p(0, 1)}L${p(0.45, 0.55)}L${p(0.25, 0.55)}L${p(0.75, 0.2)}L${p(0.45, 0.2)}L${p(1, 0)}L${p(-1, 0)}L${p(-0.45, 0.2)}L${p(-0.75, 0.2)}L${p(-0.25, 0.55)}L${p(-0.45, 0.55)}Z`
}

const trees = (() => {
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  let d = ""
  for (let x = 268; x < 892; x += 9 + rand() * 9) {
    const t = (x - 268) / 624
    const h = 10 + Math.sin(Math.PI * Math.pow(t, 0.8)) * 34 * (0.6 + rand() * 0.5)
    d += pine(x, 299 - Math.sin(Math.PI * t) * 6, h)
  }
  for (let x = 1178; x < 1446; x += 8 + rand() * 8) {
    const t = (x - 1178) / 262
    d += pine(x, 300 - t * 40, 16 + t * 30 + rand() * 16)
  }
  return d
})()

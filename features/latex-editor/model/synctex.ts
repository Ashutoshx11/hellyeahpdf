// SyncTeX links places in the PDF to lines of the source. TeX writes main.synctex.gz beside the PDF; this reads
// its (unzipped) text. Plain data, so it is tested in Node.
//
// The file lists the inputs ("Input:<tag>:<path>"), then for each page ("{<page>" … "}<page>") the boxes TeX
// placed: "[" and "(" open vertical and horizontal boxes, "h", "x", "k", "g", "$" are smaller records. Each has
// "<tag>,<line>:<x>,<y>" and boxes add ":<width>,<height>,<depth>", in scaled points from the page's top left.

/** A place on a PDF page, in PDF points from the page's top left. */
export type PdfBox = { page: number; x: number; y: number; width: number; height: number }
export type SourcePlace = { file: string; line: number }
type Run = PdfBox & SourcePlace & { kind: string }
export type SyncTex = { runs: Run[]; files: Map<number, string> }

// TeX points are 1/72.27 inch and scaled points 1/65536 of those; PDF points are 1/72 inch.
const POINTS_PER_SP = 72 / 72.27 / 65536

/**
 * Parses SyncTeX text. `projectPath` turns the engine's paths (absolute, or starting "./") into project paths;
 * inputs it returns null for (TeX Live's own files) are left out.
 */
export function parseSyncTex(text: string, projectPath: (path: string) => string | null): SyncTex {
  const files = new Map<number, string>()
  const runs: Run[] = []
  let unit = 1
  let xOffset = 0
  let yOffset = 0
  let magnification = 1000
  let page = 0
  for (const line of text.split("\n")) {
    if (line.startsWith("Input:")) {
      const match = line.match(/^Input:(\d+):(.*)$/)
      const path = match && projectPath(match[2].trim())
      if (match && path) files.set(Number(match[1]), path)
      continue
    }
    if (line.startsWith("Unit:")) { unit = Number(line.slice(5)) || 1; continue }
    if (line.startsWith("X Offset:")) { xOffset = Number(line.slice(9)) || 0; continue }
    if (line.startsWith("Y Offset:")) { yOffset = Number(line.slice(9)) || 0; continue }
    if (line.startsWith("Magnification:")) { magnification = Number(line.slice(14)) || 1000; continue }
    const kind = line[0]
    if (kind === "{") { page = Number(line.slice(1)) || page; continue }
    if (!page || !"[(hxkg$v".includes(kind)) continue
    const record = line.slice(1).match(/^(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+)(?::(-?\d+),(-?\d+),(-?\d+))?/)
    if (!record) continue
    const file = files.get(Number(record[1]))
    if (!file) continue
    const scale = (unit * magnification) / 1000 * POINTS_PER_SP
    const width = Number(record[5] ?? 0) * scale
    const height = Number(record[6] ?? 0) * scale
    const depth = Number(record[7] ?? 0) * scale
    const x = (Number(record[3]) + xOffset) * scale
    const baseline = (Number(record[4]) + yOffset) * scale
    runs.push({ kind, page, file, line: Number(record[2]), x, y: baseline - height, width: Math.max(width, 0), height: Math.max(height + depth, 0) })
  }
  return { runs, files }
}

/**
 * The source line at a point on a page: the smallest horizontal box around the point, else the nearest record
 * on the same line of text, else the nearest record on the page.
 */
export function sourceAt(sync: SyncTex, page: number, x: number, y: number): SourcePlace | null {
  const onPage = sync.runs.filter((run) => run.page === page)
  if (!onPage.length) return null
  const around = onPage
    .filter((run) => run.kind === "(" && run.width > 0 && x >= run.x && x <= run.x + run.width && y >= run.y && y <= run.y + run.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)
  const candidates = around.length ? around : onPage
  const distance = (run: Run) => {
    const dy = y < run.y ? run.y - y : y > run.y + run.height ? y - run.y - run.height : 0
    const dx = x < run.x ? run.x - x : x > run.x + run.width ? x - run.x - run.width : 0
    return dy * 4 + dx
  }
  // Inside a line of text, the small records (words, glue) know their source lines. The line's first record often
  // carries the paragraph's last line, so they vote, each counting more the closer it is to the point.
  const line = around.length ? around[around.length - 1] : null
  const inside = line ? onPage.filter((run) => run.kind !== "[" && run.kind !== "(" && run.y + run.height >= line.y - 0.5 && run.y <= line.y + line.height + 0.5) : []
  if (inside.length) {
    const votes = new Map<string, { place: SourcePlace; score: number }>()
    for (const run of inside) {
      const key = `${run.file}:${run.line}`
      const entry = votes.get(key) ?? { place: { file: run.file, line: run.line }, score: 0 }
      entry.score += Math.exp(-Math.abs(run.x - x) / 30)
      votes.set(key, entry)
    }
    return [...votes.values()].sort((a, b) => b.score - a.score)[0].place
  }
  const best = [...candidates].sort((a, b) => distance(a) - distance(b))[0]
  return best ? { file: best.file, line: best.line } : null
}

/**
 * Where a source line ended up: the lines of text (horizontal boxes) holding what it made, on the first page it
 * appears (or the nearest later line that made anything). Null if nothing on any page came from that file.
 */
export function pdfAt(sync: SyncTex, file: string, line: number): PdfBox[] | null {
  const fromFile = sync.runs.filter((run) => run.file === file)
  if (!fromFile.length) return null
  const lines = [...new Set(fromFile.map((run) => run.line))].sort((a, b) => a - b)
  const target = lines.find((candidate) => candidate >= line) ?? lines[lines.length - 1]
  const matches = fromFile.filter((run) => run.line === target)
  const page = Math.min(...matches.map((run) => run.page))
  const onPage = matches.filter((run) => run.page === page)
  // A box records the line its paragraph ended on, but the words inside it know their own line, so find the
  // innermost line of text around each matching record.
  const lineBoxes = sync.runs.filter((run) => run.page === page && run.kind === "(" && run.width > 0)
  const chosen = new Set<Run>()
  for (const match of onPage) {
    const around = lineBoxes
      .filter((box) => match.y + match.height >= box.y - 0.5 && match.y <= box.y + box.height + 0.5 && match.x >= box.x - 0.5 && match.x <= box.x + box.width + 0.5)
      .sort((a, b) => b.width * b.height - a.width * a.height)
    // The outermost box is the whole line of text; nested ones are words or section numbers.
    if (around[0] && around[0].height > 0) chosen.add(around[0])
  }
  const boxes = chosen.size ? [...chosen] : onPage
  return boxes
    .sort((a, b) => a.y - b.y)
    .map(({ page: at, x, y, width, height }) => ({ page: at, x, y, width: width || 4, height: height || 10 }))
}

/** The engine's path for an input ("/home/web_user/project_dir/./chapters/a.tex") as a project path, if it is one. */
export function projectPathOf(enginePath: string) {
  const match = enginePath.match(/(?:^|\/)project_dir\/(?:\.\/)?(.+)$/) ?? enginePath.match(/^\.\/(.+)$/)
  return match ? match[1].replace(/^(\.\/)+/, "") : null
}

/** Unzips SyncTeX output in the browser. */
export async function unzipSyncTex(gzipped: Uint8Array) {
  const stream = new Blob([gzipped as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"))
  return new Response(stream).text()
}

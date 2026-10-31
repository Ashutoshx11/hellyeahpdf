/** Standard PDF fonts only print basic Latin; keep ₹ readable and blank out anything else. */
export function pdfSafe(value: string) {
  return value.replace(/[^\x20-\x7E]/g, (character) => character === "₹" ? "Rs." : " ")
}

export function wrapText(value: string, max = 72) {
  const words = pdfSafe(value).split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    if (`${line} ${word}`.trim().length > max && line) {
      lines.push(line)
      line = word
    } else line = `${line} ${word}`.trim()
  }
  if (line) lines.push(line)
  return lines.length ? lines : [""]
}

export function pdfFileName(value: string, fallback: string) {
  return `${value.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || fallback}.pdf`
}

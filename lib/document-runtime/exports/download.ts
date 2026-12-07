import { recordDownload } from "../../workspace/library.ts"
import { notify, shortSize } from "../../workspace/notify.ts"
import { nameDownload } from "./download-name.ts"

export function downloadPdfArtifact(blob: Blob, suggestedName: string) {
  nameDownload(suggestedName, (fileName) => save(blob, fileName))
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  try {
    anchor.href = url
    anchor.download = fileName
    anchor.hidden = true
    document.body.appendChild(anchor)
    anchor.click()
    recordDownload(fileName)
    announce(fileName, blob.size)
  } finally {
    anchor.remove()
    // Leave time for the browser to consume the Blob, including consecutive downloads.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

/** Downloads close together share one toast ("Downloaded 3 files"), so saving every page of a PDF doesn't pile them up. */
const burst = { count: 0, bytes: 0, last: 0 }
function announce(fileName: string, bytes: number) {
  const now = Date.now()
  if (now - burst.last > 2_500) { burst.count = 0; burst.bytes = 0 }
  burst.count += 1
  burst.bytes += bytes
  burst.last = now
  notify.success(burst.count === 1 ? "Downloaded" : `Downloaded ${burst.count} files`, {
    id: "download",
    description: burst.count === 1 ? `${fileName} · ${shortSize(bytes)}` : `${shortSize(burst.bytes)} in all`,
  })
}

/** Opens the print tab during the click itself; browsers block tabs opened after an await. */
export function openPrintWindow() {
  const target = window.open("about:blank", "_blank")
  if (target) target.opener = null
  return target
}

export type PdfDelivery = "downloaded" | "printing" | "print-blocked"

/**
 * Hands a finished PDF to the user. Pass the tab from `openPrintWindow` to print; if that tab was
 * blocked or closed, the PDF downloads instead so a generated file is never thrown away.
 */
export function deliverPdf(blob: Blob, fileName: string, printTarget?: Window | null): PdfDelivery {
  if (printTarget === undefined) {
    downloadPdfArtifact(blob, fileName)
    return "downloaded"
  }
  if (!printTarget || printTarget.closed) {
    downloadPdfArtifact(blob, fileName)
    return "print-blocked"
  }
  const url = URL.createObjectURL(blob)
  printTarget.location.href = url
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return "printing"
}

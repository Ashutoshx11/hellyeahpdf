export function downloadPdfArtifact(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  try {
    anchor.href = url
    anchor.download = fileName
    anchor.hidden = true
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    // Leave time for the browser to consume the Blob, including consecutive downloads.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

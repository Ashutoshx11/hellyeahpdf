// A file picked from the toolbar has to reach whichever tool page opens next.
// It lives here, in memory only, until that page takes it. Nothing is persisted.
let handedOff: File | null = null

export function handOffFile(file: File) {
  handedOff = file
}

export function takeHandedOffFile() {
  const file = handedOff
  handedOff = null
  return file
}

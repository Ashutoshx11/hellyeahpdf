import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream } from "pdf-lib"

// Reading raw image XObjects, shared by image compression and image extraction.

/** Reverses PNG row predictors (DecodeParms /Predictor 10–15) for 8-bit samples. */
export function unpredictPng(data: Uint8Array, width: number, height: number, colors: number) {
  const rowBytes = width * colors
  const stride = rowBytes + 1
  if (data.length < stride * height) return null
  const output = new Uint8Array(rowBytes * height)
  for (let row = 0; row < height; row += 1) {
    const filter = data[row * stride]
    const current = output.subarray(row * rowBytes, (row + 1) * rowBytes)
    const previous = row ? output.subarray((row - 1) * rowBytes, row * rowBytes) : new Uint8Array(rowBytes)
    for (let index = 0; index < rowBytes; index += 1) {
      const raw = data[row * stride + 1 + index]
      const left = index >= colors ? current[index - colors] : 0
      const up = previous[index]
      const upLeft = index >= colors ? previous[index - colors] : 0
      let predicted = 0
      if (filter === 1) predicted = left
      else if (filter === 2) predicted = up
      else if (filter === 3) predicted = (left + up) >> 1
      else if (filter === 4) {
        const estimate = left + up - upLeft
        const toLeft = Math.abs(estimate - left), toUp = Math.abs(estimate - up), toUpLeft = Math.abs(estimate - upLeft)
        predicted = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft
      } else if (filter !== 0) return null
      current[index] = (raw + predicted) & 0xff
    }
  }
  return output
}

export function number(dict: PDFDict, key: string) {
  const value = dict.lookup(PDFName.of(key))
  return value instanceof PDFNumber ? value.asNumber() : undefined
}

export function singleFilter(dict: PDFDict) {
  const filter = dict.lookup(PDFName.of("Filter"))
  if (filter instanceof PDFName) return filter.asString()
  if (filter instanceof PDFArray && filter.size() === 1) {
    const only = filter.lookup(0)
    return only instanceof PDFName ? only.asString() : null
  }
  return filter === undefined ? "" : null
}

/** Returns the channel count for colour spaces we can safely re-encode as RGB JPEG, or null. */
export function channels(dict: PDFDict): { colors: 1 | 3; keepColorSpace: boolean } | null {
  const space = dict.lookup(PDFName.of("ColorSpace"))
  if (space instanceof PDFName) {
    if (space.asString() === "/DeviceRGB") return { colors: 3, keepColorSpace: true }
    if (space.asString() === "/DeviceGray") return { colors: 1, keepColorSpace: false }
    return null
  }
  if (space instanceof PDFArray && space.size() === 2 && space.lookup(0) instanceof PDFName && (space.lookup(0) as PDFName).asString() === "/ICCBased") {
    const profile = space.lookup(1)
    const count = profile instanceof PDFRawStream ? number(profile.dict, "N") : undefined
    // An RGB ICC profile still describes our RGB JPEG; a gray one does not, so that becomes DeviceRGB.
    if (count === 3) return { colors: 3, keepColorSpace: true }
    if (count === 1) return { colors: 1, keepColorSpace: false }
  }
  return null
}


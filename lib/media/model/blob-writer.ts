/**
 * Collects a muxer's writes into blob parts. Muxers mostly append, but some go back to patch a header (an MP4's
 * size fields, or its reserved space for the index), so a write may land on bytes already written. Parts are
 * kept as written so a large file never needs one contiguous buffer.
 */
export class ChunkWriter {
  private chunks: { position: number; data: Uint8Array }[] = []
  private end = 0

  get size() {
    return this.end
  }

  write(position: number, bytes: Uint8Array) {
    // Copied: muxers may reuse their buffers after the call returns.
    const data = bytes.slice()
    if (position > this.end) {
      this.chunks.push({ position: this.end, data: new Uint8Array(position - this.end) })
      this.end = position
    }
    if (position === this.end) {
      this.chunks.push({ position, data })
      this.end += data.length
      return
    }
    // A patch over earlier bytes, possibly running past the end.
    const patchEnd = position + data.length
    for (const chunk of this.chunks) {
      const chunkEnd = chunk.position + chunk.data.length
      if (chunkEnd <= position || chunk.position >= patchEnd) continue
      const from = Math.max(position, chunk.position)
      const to = Math.min(patchEnd, chunkEnd)
      chunk.data.set(data.subarray(from - position, to - position), from - chunk.position)
    }
    if (patchEnd > this.end) {
      const tail = data.subarray(this.end - position)
      this.chunks.push({ position: this.end, data: tail })
      this.end = patchEnd
    }
  }

  /** The parts in order, for `new Blob(parts)`. The writer is empty afterwards. */
  take(): Uint8Array<ArrayBuffer>[] {
    const parts = this.chunks.map((chunk) => chunk.data as Uint8Array<ArrayBuffer>)
    this.chunks = []
    this.end = 0
    return parts
  }
}

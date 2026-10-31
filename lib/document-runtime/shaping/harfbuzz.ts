// HarfBuzz, the text shaping engine browsers, LibreOffice and Android use, compiled to WebAssembly by
// harfbuzzjs (MIT; HarfBuzz itself is under the "Old MIT" licence). Its two builds are loaded as plain
// WebAssembly and called through HarfBuzz's C API, without the Emscripten glue, so the same code runs in
// the PDF worker and in Node tests. The shaper turns text into positioned glyphs (joining, reordering
// vowel signs, half forms, conjuncts); the subsetter cuts a font down to the glyphs a document uses.

// Must match the pinned harfbuzzjs version that scripts/sync-font-assets.mjs copies to /public.
export const HARFBUZZ_VERSION = "1.6.4"

export type HarfBuzzBinaries = { shaper: Uint8Array; subsetter: Uint8Array }
/** One shaped glyph, in font units; `cluster` is the index in the text (UTF-16) it came from. */
export type ShapedGlyph = { id: number; cluster: number; advance: number; dx: number; dy: number }

type Exports = Record<string, CallableFunction> & { memory: WebAssembly.Memory }

const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF]/
const LETTER = /[\p{L}\p{M}]/u

/**
 * Splits text into runs of one script, since HarfBuzz shapes a buffer as the script of its first letter:
 * "Total: किताब" in one buffer would shape the Hindi as Latin. Spaces, digits and punctuation join the run
 * they are in (or, at the start, the run that follows).
 */
export function scriptRuns(text: string) {
  const runs: Array<{ start: number; end: number }> = []
  let script: "devanagari" | "other" | null = null
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    const kind = DEVANAGARI.test(character) ? "devanagari" : LETTER.test(character) ? "other" : null
    if (!kind) continue
    if (script && kind !== script) {
      // Spaces and punctuation between the two scripts stay with the run before them.
      runs.push({ start, end: index })
      start = index
    }
    script = kind
  }
  runs.push({ start, end: text.length })
  return runs.filter((run) => run.end > run.start)
}

function bytesOf(exports: Exports) {
  return new Uint8Array(exports.memory.buffer)
}

/** Copies bytes into the module's memory; free the pointer when done. */
function copyIn(exports: Exports, bytes: Uint8Array) {
  const pointer = exports.malloc(bytes.byteLength) as number
  bytesOf(exports).set(bytes, pointer)
  return pointer
}

async function instantiate(binary: Uint8Array, imports: WebAssembly.Imports) {
  const { instance } = await WebAssembly.instantiate(binary, imports) as unknown as WebAssembly.WebAssemblyInstantiatedSource
  return instance.exports as unknown as Exports
}

const HB_MEMORY_MODE_WRITABLE = 2
// HB_SUBSET_FLAGS_NO_HINTING | HB_SUBSET_FLAGS_RETAIN_GIDS: glyph ids stay as shaped, hints are dropped.
const SUBSET_FLAGS = 0x1 | 0x2

export class HarfBuzz {
  private shaper: Exports
  private subsetter: Exports

  private constructor(shaper: Exports, subsetter: Exports) {
    this.shaper = shaper
    this.subsetter = subsetter
  }

  static async load(binaries: HarfBuzzBinaries) {
    // The memory to grow is only known once the module exists.
    const heap: { memory?: WebAssembly.Memory } = {}
    const fail = () => { throw new Error("HarfBuzz stopped unexpectedly.") }
    const shaper = await instantiate(binaries.shaper, {
      wasi_snapshot_preview1: { proc_exit: fail },
      env: {
        _emscripten_runtime_keepalive_clear: () => {},
        _abort_js: fail,
        _setitimer_js: () => 0,
        // Grows memory in whole pages when HarfBuzz asks for more.
        emscripten_resize_heap: (requested: number) => {
          const memory = heap.memory!
          const needed = Math.ceil(((requested >>> 0) - memory.buffer.byteLength) / 65_536)
          try { if (needed > 0) memory.grow(needed); return 1 } catch { return 0 }
        },
      },
    })
    heap.memory = shaper.memory
    shaper.__wasm_call_ctors()
    const subsetter = await instantiate(binaries.subsetter, {})
    subsetter._initialize()
    return new HarfBuzz(shaper, subsetter)
  }

  /** Opens a font for shaping. Call `close` when it is no longer needed. */
  openFont(font: Uint8Array) {
    const exports = this.shaper
    const data = copyIn(exports, font)
    const blob = exports.hb_blob_create(data, font.byteLength, HB_MEMORY_MODE_WRITABLE, 0, 0)
    const face = exports.hb_face_create(blob, 0)
    const handle = exports.hb_font_create(face)
    const upem = exports.hb_face_get_upem(face) as number

    /** Shapes text of one script; HarfBuzz works out the script and direction from it. */
    function shapeRun(text: string): ShapedGlyph[] {
      const buffer = exports.hb_buffer_create()
      const units = new Uint16Array(text.length)
      for (let index = 0; index < text.length; index += 1) units[index] = text.charCodeAt(index)
      const pointer = copyIn(exports, new Uint8Array(units.buffer))
      // UTF-16, so clusters are indexes into the JavaScript string.
      exports.hb_buffer_add_utf16(buffer, pointer, text.length, 0, text.length)
      exports.free(pointer)
      exports.hb_buffer_guess_segment_properties(buffer)
      exports.hb_shape(handle, buffer, 0, 0)
      const count = exports.hb_buffer_get_length(buffer) as number
      // hb_glyph_info_t and hb_glyph_position_t are both five 32-bit fields.
      const infos = new Uint32Array(exports.memory.buffer, exports.hb_buffer_get_glyph_infos(buffer, 0) as number, count * 5).slice()
      const positions = new Int32Array(exports.memory.buffer, exports.hb_buffer_get_glyph_positions(buffer, 0) as number, count * 5).slice()
      exports.hb_buffer_destroy(buffer)
      return Array.from({ length: count }, (_, index) => ({
        id: infos[index * 5], cluster: infos[index * 5 + 2],
        advance: positions[index * 5], dx: positions[index * 5 + 2], dy: positions[index * 5 + 3],
      }))
    }

    return {
      upem,
      /** The glyph's own advance width, in font units. */
      advance: (glyph: number) => exports.hb_font_get_glyph_h_advance(handle, glyph) as number,
      /** Ascender and descender, in font units (the descender is negative). */
      extents: () => {
        const pointer = exports.malloc(48) as number
        exports.hb_font_get_h_extents(handle, pointer)
        const [ascender, descender] = new Int32Array(exports.memory.buffer, pointer, 2)
        exports.free(pointer)
        return { ascender, descender }
      },
      /** Shapes the text a script run at a time; clusters stay indexes into the whole text. */
      shape: (text: string): ShapedGlyph[] => scriptRuns(text).flatMap(({ start, end }) =>
        shapeRun(text.slice(start, end)).map((glyph) => ({ ...glyph, cluster: glyph.cluster + start }))),
      close: () => {
        exports.hb_font_destroy(handle)
        exports.hb_face_destroy(face)
        exports.hb_blob_destroy(blob)
        exports.free(data)
      },
    }
  }

  /** The font with only these glyphs (and the ones they are built from), keeping every glyph's id. */
  subset(font: Uint8Array, glyphs: Iterable<number>) {
    const exports = this.subsetter
    const data = copyIn(exports, font)
    const blob = exports.hb_blob_create(data, font.byteLength, HB_MEMORY_MODE_WRITABLE, 0, 0)
    const face = exports.hb_face_create(blob, 0)
    const input = exports.hb_subset_input_create_or_fail()
    const set = exports.hb_subset_input_glyph_set(input)
    for (const glyph of glyphs) exports.hb_set_add(set, glyph)
    exports.hb_subset_input_set_flags(input, SUBSET_FLAGS)
    const result = exports.hb_subset_or_fail(face, input)
    try {
      if (!result) throw new Error("The font couldn’t be cut down to the glyphs used.")
      const output = exports.hb_face_reference_blob(result)
      const length = exports.malloc(4) as number
      const pointer = exports.hb_blob_get_data(output, length) as number
      const size = new Uint32Array(exports.memory.buffer, length, 1)[0]
      const bytes = bytesOf(exports).slice(pointer, pointer + size)
      exports.free(length)
      exports.hb_blob_destroy(output)
      return bytes
    } finally {
      if (result) exports.hb_face_destroy(result)
      exports.hb_subset_input_destroy(input)
      exports.hb_face_destroy(face)
      exports.hb_blob_destroy(blob)
      exports.free(data)
    }
  }
}

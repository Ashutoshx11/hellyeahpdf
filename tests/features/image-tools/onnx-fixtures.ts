/**
 * Tiny ONNX models with the same inputs and outputs as the real ones, written byte by byte (ONNX files are
 * protobuf), so the browser tests run the real onnxruntime-web pipeline without downloading 120 MB of weights.
 *
 * - background: a 1×1 convolution and a sigmoid that call reddish pixels "subject" and the rest background;
 * - upscale: ×4 nearest-neighbour, optionally with a slow, input-dependent side branch (for cancel tests);
 * - inpaint: MI-GAN's signature (uint8 image and mask in, uint8 image out), filling holes with grey 128.
 */

import { createHash } from "node:crypto"

/* ---------------------------------------------------------- protobuf */

type Field = Uint8Array

/** Protobuf varint; the fixtures only ever write non-negative values. */
function varint(value: number) {
  let rest = value
  const bytes: number[] = []
  do {
    let byte = rest % 128
    rest = Math.floor(rest / 128)
    if (rest > 0) byte |= 0x80
    bytes.push(byte)
  } while (rest > 0)
  return Uint8Array.from(bytes)
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { out.set(part, offset); offset += part.length }
  return out
}

const tag = (field: number, wire: number) => varint((field << 3) | wire)
const int = (field: number, value: number): Field => concat([tag(field, 0), varint(value)])
const bytes = (field: number, value: Uint8Array): Field => concat([tag(field, 2), varint(value.length), value])
const str = (field: number, value: string): Field => bytes(field, new TextEncoder().encode(value))
const message = (field: number, ...parts: Field[]): Field => bytes(field, concat(parts))

const FLOAT = 1
const UINT8 = 2
const INT64 = 7

type Dim = number | string
const valueInfo = (field: number, name: string, type: number, dims: Dim[]) =>
  message(field, str(1, name), message(2, message(1, int(1, type), message(2, ...dims.map((dim) => message(1, typeof dim === "number" ? int(1, dim) : str(2, dim)))))))

function tensor(name: string, type: number, dims: number[], values: number[]) {
  const raw = type === FLOAT ? new Uint8Array(new Float32Array(values).buffer) : new Uint8Array(new BigInt64Array(values.map(BigInt)).buffer)
  return message(5, ...dims.map((dim) => int(1, dim)), int(2, type), str(8, name), bytes(9, raw))
}

type Attribute = { name: string; int?: number; string?: string }
// AttributeProto: i (3) with type INT (2), or s (4) with type STRING (3).
const attribute = (a: Attribute) => message(5, str(1, a.name), ...(a.string !== undefined ? [str(4, a.string), int(20, 3)] : [int(3, a.int!), int(20, 2)]))

const node = (op: string, inputs: string[], outputs: string[], attributes: Attribute[] = []) =>
  message(1, ...inputs.map((input) => str(1, input)), ...outputs.map((output) => str(2, output)), str(3, `${op}_${outputs[0]}`), str(4, op), ...attributes.map(attribute))

function model(parts: Field[]) {
  return concat([int(1, 8), str(2, "hellyeah-test"), message(7, str(2, "test"), ...parts), message(8, str(1, ""), int(2, 13))])
}

/* ------------------------------------------------------------- models */

export function backgroundModel() {
  // ISNet input is value/255 − 0.5 per channel: red minus green separates a red subject from white or grey.
  return model([
    node("Conv", ["input", "w", "b"], ["logits"]),
    node("Sigmoid", ["logits"], ["output"]),
    tensor("w", FLOAT, [1, 3, 1, 1], [20, -20, 0]),
    tensor("b", FLOAT, [1], [-5]),
    valueInfo(11, "input", FLOAT, [1, 3, 1024, 1024]),
    valueInfo(12, "output", FLOAT, [1, 1, 1024, 1024]),
  ])
}

/** `slow` > 0 adds a `slow`×`slow` matrix product that depends on the input, so each tile takes a while. */
export function upscaleModel({ slow = 0 } = {}) {
  const parts = [
    node("Resize", ["input", "", "scales"], [slow ? "upscaled" : "output"], [{ name: "mode", string: "nearest" }]),
    tensor("scales", FLOAT, [4], [1, 1, 4, 4]),
    valueInfo(11, "input", FLOAT, [1, 3, "height", "width"]),
    valueInfo(12, "output", FLOAT, [1, 3, "out_height", "out_width"]),
  ]
  if (slow) {
    parts.push(
      node("ReduceMean", ["input"], ["mean"], [{ name: "keepdims", int: 0 }]),
      node("Expand", ["mean", "square"], ["big"]),
      node("MatMul", ["big", "big"], ["product"]),
      node("ReduceSum", ["product"], ["total"], [{ name: "keepdims", int: 0 }]),
      node("Mul", ["total", "zero"], ["nothing"]),
      node("Add", ["upscaled", "nothing"], ["output"]),
      tensor("square", INT64, [2], [slow, slow]),
      tensor("zero", FLOAT, [], [0]),
    )
  }
  return model(parts)
}

export function inpaintModel() {
  return model([
    node("Cast", ["image"], ["imageF"], [{ name: "to", int: FLOAT }]),
    node("Cast", ["mask"], ["maskF"], [{ name: "to", int: FLOAT }]),
    node("Div", ["maskF", "c255"], ["keep"]),
    node("Mul", ["imageF", "keep"], ["kept"]),
    node("Sub", ["one", "keep"], ["hole"]),
    node("Mul", ["hole", "c128"], ["grey"]),
    node("Add", ["kept", "grey"], ["mixed"]),
    node("Cast", ["mixed"], ["result"], [{ name: "to", int: UINT8 }]),
    tensor("c255", FLOAT, [], [255]),
    tensor("c128", FLOAT, [], [128]),
    tensor("one", FLOAT, [], [1]),
    valueInfo(11, "image", UINT8, ["batch_size", 3, "height", "width"]),
    valueInfo(11, "mask", UINT8, ["batch_size", 1, "height", "width"]),
    valueInfo(12, "result", UINT8, ["batch_size", 3, "height", "width"]),
  ])
}

/** What the page's test hook needs: where to fetch it, and its size and checksum (checked like the real ones). */
export function served(name: string, onnx: Uint8Array) {
  return { url: `https://huggingface.co/hellyeah-test/models/resolve/0000000000000000000000000000000000000000/${name}.onnx`, bytes: onnx.length, sha256: createHash("sha256").update(onnx).digest("hex"), body: Buffer.from(onnx) }
}

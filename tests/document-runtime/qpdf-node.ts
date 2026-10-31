import { createRequire } from "node:module"

import type { QpdfFactory, QpdfInstance } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { pdfFixture } from "./fixtures.ts"

const require = createRequire(import.meta.url)
const wasm = require.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm")

/**
 * qpdf loaded from node_modules. Emscripten sets process.exitCode when qpdf exits with an error
 * (e.g. a wrong password), which would fail the test file, so each call restores it.
 */
export const nodeQpdf: QpdfFactory = async () => {
  const instance = await (require("@neslinesli93/qpdf-wasm")({ locateFile: () => wasm, noInitialRun: true }) as Promise<QpdfInstance>)
  const callMain = instance.callMain.bind(instance)
  instance.callMain = (args) => {
    const exitCode = process.exitCode
    try { return callMain(args) } finally { process.exitCode = exitCode }
  }
  return instance
}

/** Encrypts a fixture with qpdf itself, so every case is a real encrypted PDF. */
export async function lockedPdf(name: string, userPassword: string, args: string[] = ["256"], labels = ["SECRET-1", "SECRET-2"]) {
  const qpdf = await nodeQpdf()
  qpdf.FS.writeFile("/plain.pdf", new Uint8Array(await (await pdfFixture("plain.pdf", labels)).arrayBuffer()))
  const weak = args[0] !== "256" ? ["--allow-weak-crypto"] : []
  try { qpdf.callMain([...weak, "--encrypt", userPassword, "owner-pass", ...args, "--", "/plain.pdf", "/locked.pdf"]) } catch { /* exit status */ }
  return new File([new Uint8Array(qpdf.FS.readFile("/locked.pdf"))], name, { type: "application/pdf" })
}

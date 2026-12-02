/**
 * The Audio Studio's own worker: the sample-by-sample work (analysing, resampling, mixing) happens here, off the
 * page. Decoded pieces arrive one at a time (transferred, not copied) and are dropped once used, so a long file
 * costs one piece of memory to analyse, and only the output to render.
 */

import { AudioAnalyser } from "../../../lib/audio/analysis.ts"
import { mixInto, resample, type Placement } from "../../../lib/audio/render.ts"
import type { AudioWorkerReply, AudioWorkerRequest } from "./audio-protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<AudioWorkerRequest>) => void) | null; postMessage: (message: AudioWorkerReply, transfer?: Transferable[]) => void }

let analyser: AudioAnalyser | null = null
let output: Float32Array[] | null = null
let outputRate = 0

function handle(request: AudioWorkerRequest): { result?: unknown; transfer?: Transferable[] } {
  switch (request.type) {
    case "analyse-start":
      analyser = new AudioAnalyser(request.sampleRate, request.channels, request.frames)
      return {}
    case "analyse-chunk":
      if (!analyser) throw new Error("No analysis started.")
      analyser.push(request.channels)
      return {}
    case "analyse-finish": {
      if (!analyser) throw new Error("No analysis started.")
      const result = analyser.finish()
      analyser = null
      return { result, transfer: [result.peaks.min.buffer, result.peaks.max.buffer, result.envelope.rms.buffer] }
    }
    case "render-start":
      output = Array.from({ length: request.channels }, () => new Float32Array(request.frames))
      outputRate = request.sampleRate
      return {}
    case "render-add": {
      if (!output) throw new Error("No render started.")
      // A clip at another rate is brought to the output's first; placements are already in output frames.
      const source = request.sampleRate === outputRate ? request.channels : request.channels.map((channel) => resample(channel, request.sampleRate, outputRate))
      const start = request.sampleRate === outputRate ? request.sourceStart : Math.round((request.sourceStart * outputRate) / request.sampleRate)
      for (const placement of request.placements as Placement[]) mixInto(output, source, start, placement)
      return {}
    }
    case "render-finish": {
      if (!output) throw new Error("No render started.")
      const channels = output
      output = null
      // A float mix can go past full scale where clips overlap; clamp rather than wrap when encoded.
      for (const channel of channels) for (let index = 0; index < channel.length; index++) channel[index] = Math.max(-1, Math.min(1, channel[index]))
      return { result: { sampleRate: outputRate, channels }, transfer: channels.map((channel) => channel.buffer) }
    }
  }
}

scope.onmessage = (event) => {
  const { id } = event.data
  try {
    const { result, transfer = [] } = handle(event.data)
    scope.postMessage({ id, ok: true, result }, transfer)
  } catch (error) {
    scope.postMessage({ id, ok: false, message: error instanceof Error ? error.message : String(error) })
  }
}

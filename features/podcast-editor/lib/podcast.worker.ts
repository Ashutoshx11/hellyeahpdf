/**
 * The Podcast Editor's worker. It holds every recording decoded at 48 kHz (16-bit, half the memory of float) and
 * mixes any stretch of the episode on request with the plan the page sends: playback asks for half a second at
 * a time, export for a few seconds at a time, so neither ever holds the whole mix. Recordings arrive in decoded
 * pieces from the media engine, are converted to 48 kHz on the way in, and analysed as they arrive (waveform,
 * 10 ms envelope, loudness).
 */

import { AudioAnalyser } from "../../../lib/audio/analysis.ts"
import { LoudnessMeter } from "../../../lib/audio/loudness.ts"
import { PcmConverter } from "../../../lib/media/model/time-stretch.ts"
import { resampleLinear } from "../../../lib/speech/model/audio.ts"

import { barLevels } from "../model/audiogram.ts"
import { PROJECT_RATE } from "../model/document.ts"
import { mixBlock, toPcm16, type MixPlan, type Source } from "../model/mix.ts"
import type { AssetAnalysis, PodcastReply, PodcastRequest } from "./protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<PodcastRequest>) => void) | null; postMessage: (message: PodcastReply, transfer?: Transferable[]) => void }

type Stored = { channels: Int16Array[]; frames: number }
type Loading = { stored: Stored; converter: PcmConverter; analyser: AudioAnalyser }

const assets = new Map<string, Stored>()
const loading = new Map<string, Loading>()
const plans = new Map<string, MixPlan>()
let meter: { meter: LoudnessMeter; peak: number } | null = null

const source = (id: string): Source | undefined => {
  const stored = assets.get(id)
  return stored ? { channels: stored.channels, scale: 1 / 32768 } : undefined
}

/** Appends converted frames, growing the store when the probe's length was short. */
function append(stored: Stored, planes: Float32Array[]) {
  const count = planes[0]?.length ?? 0
  if (!count) return
  if (stored.frames + count > stored.channels[0].length) {
    const size = Math.max(stored.frames + count, Math.ceil(stored.channels[0].length * 1.25))
    stored.channels = stored.channels.map((channel) => {
      const grown = new Int16Array(size)
      grown.set(channel.subarray(0, stored.frames))
      return grown
    })
  }
  stored.channels.forEach((channel, index) => {
    const plane = planes[index]
    for (let frame = 0; frame < count; frame++) {
      const value = Math.max(-1, Math.min(1, plane[frame]))
      channel[stored.frames + frame] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767)
    }
  })
  stored.frames += count
}

function plan(key: string) {
  const found = plans.get(key)
  if (!found) throw new Error("That mix is out of date.")
  return found
}

function handle(request: PodcastRequest): { result?: unknown; transfer?: Transferable[] } {
  switch (request.type) {
    case "asset-begin": {
      const channels = Math.min(2, Math.max(1, request.channels))
      const frames = Math.max(1, request.frames)
      assets.delete(request.asset)
      loading.set(request.asset, {
        stored: { channels: Array.from({ length: channels }, () => new Int16Array(frames + PROJECT_RATE)), frames: 0 },
        converter: new PcmConverter(request.sampleRate, PROJECT_RATE, channels),
        // A peak per 10 ms: sharp at any zoom the timeline offers.
        analyser: new AudioAnalyser(PROJECT_RATE, channels, frames, Math.ceil(frames / (PROJECT_RATE / 100))),
      })
      return {}
    }
    case "asset-chunk": {
      const entry = loading.get(request.asset)
      if (!entry) throw new Error("No recording is being read.")
      const planes = entry.converter.push(request.channels)
      append(entry.stored, planes)
      entry.analyser.push(planes)
      return {}
    }
    case "asset-end": {
      const entry = loading.get(request.asset)
      if (!entry) throw new Error("No recording is being read.")
      loading.delete(request.asset)
      const rest = entry.converter.flush()
      append(entry.stored, rest)
      entry.analyser.push(rest)
      const { stored } = entry
      // Exactly as long as the sound: the spare room goes.
      stored.channels = stored.channels.map((channel) => channel.slice(0, stored.frames))
      assets.set(request.asset, stored)
      const analysis = entry.analyser.finish()
      const result: AssetAnalysis = { frames: stored.frames, channels: stored.channels.length, peaks: analysis.peaks, envelope: analysis.envelope, loudness: analysis.loudness, peak: analysis.peak }
      return { result, transfer: [result.peaks.min.buffer, result.peaks.max.buffer, result.envelope.rms.buffer] }
    }
    case "asset-drop":
      assets.delete(request.asset)
      loading.delete(request.asset)
      return {}
    case "extract": {
      const stored = assets.get(request.asset)
      if (!stored) throw new Error("That recording isn’t loaded.")
      const from = Math.max(0, Math.min(stored.frames, request.from))
      const to = Math.max(from, Math.min(stored.frames, request.to))
      const out = new Float32Array(to - from)
      for (const channel of stored.channels) for (let index = from; index < to; index++) out[index - from] += channel[index] / 32768 / stored.channels.length
      return { result: out, transfer: [out.buffer] }
    }
    case "plan":
      plans.set(request.key, request.plan)
      // Playback and an export can each be using one; older ones go.
      while (plans.size > 6) plans.delete(plans.keys().next().value!)
      return {}
    case "mix": {
      const mixed = mixBlock(plan(request.key), source, request.start, request.frames, request.channels)
      if (request.meter && meter) {
        meter.meter.push(mixed)
        for (const channel of mixed) for (let index = 0; index < channel.length; index++) meter.peak = Math.max(meter.peak, Math.abs(channel[index]))
      }
      if (request.output === "none") return {}
      if (request.output === "f32") return { result: mixed, transfer: mixed.map((channel) => channel.buffer) }
      if (request.output === "s16-16k") {
        const mono = mixed.length === 1 ? mixed[0] : mixed[0].map((value, index) => (value + mixed[1][index]) / 2)
        const bytes = toPcm16([resampleLinear(mono, PROJECT_RATE, 16_000)])
        return { result: bytes, transfer: [bytes.buffer] }
      }
      const bytes = toPcm16(mixed)
      return { result: bytes, transfer: [bytes.buffer] }
    }
    case "meter-begin":
      meter = { meter: new LoudnessMeter(PROJECT_RATE, request.channels), peak: 0 }
      return {}
    case "meter-end": {
      if (!meter) throw new Error("Nothing was measured.")
      const result = { loudness: meter.meter.integrated(), peak: meter.peak }
      meter = null
      return { result }
    }
    case "audiogram": {
      const mixed = mixBlock(plan(request.key), source, request.start, request.frames, 2)
      const mono = mixed[0].map((value, index) => (value + mixed[1][index]) / 2)
      const count = Math.max(1, Math.round((request.frames / PROJECT_RATE) * request.fps))
      const levels = barLevels(mono, PROJECT_RATE, count, request.count, request.style, request.fps)
      return { result: { pcm: { sampleRate: PROJECT_RATE, channels: mixed }, levels }, transfer: [...mixed.map((channel) => channel.buffer), levels.buffer] }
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

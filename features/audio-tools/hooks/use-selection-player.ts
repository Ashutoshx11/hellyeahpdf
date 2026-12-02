"use client"

import * as React from "react"

import { fadeCurve } from "@/lib/audio/render"

/**
 * Plays part of a file in an <audio> element: from `start`, stopping at `end`, with the fades heard as volume
 * ramps. The playhead follows each animation frame, so the stop lands within a frame of the end. Attach the
 * element with `ref={audioRef}`.
 */
export function useSelectionPlayer(file: Blob | undefined) {
  const audioRef = React.useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = React.useState(false)
  const [playhead, setPlayhead] = React.useState<number | null>(null)
  const [failedFor, setFailedFor] = React.useState<Blob | null>(null)
  const frame = React.useRef(0)
  const unplayable = Boolean(file) && failedFor === file

  const stop = React.useCallback(() => {
    cancelAnimationFrame(frame.current)
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.volume = 1
    }
    setPlaying(false)
    setPlayhead(null)
  }, [])

  React.useEffect(() => {
    const audio = audioRef.current
    if (!audio || !file) return
    const url = URL.createObjectURL(file)
    audio.src = url
    const failed = () => setFailedFor(file)
    audio.addEventListener("error", failed)
    return () => {
      cancelAnimationFrame(frame.current)
      audio.removeEventListener("error", failed)
      audio.pause()
      audio.removeAttribute("src")
      audio.load()
      URL.revokeObjectURL(url)
    }
  }, [file])

  const play = React.useCallback(async (start: number, end: number, fadeIn = 0, fadeOut = 0) => {
    const audio = audioRef.current
    if (!audio) return
    cancelAnimationFrame(frame.current)
    audio.currentTime = start
    audio.volume = fadeIn > 0 ? 0 : 1
    try {
      await audio.play()
    } catch {
      if (file) setFailedFor(file)
      return
    }
    setPlaying(true)
    const tick = () => {
      const time = audio.currentTime
      if (time >= end || audio.ended || audio.paused) return stop()
      let volume = 1
      if (fadeIn > 0 && time - start < fadeIn) volume *= fadeCurve((time - start) / fadeIn, "smooth")
      if (fadeOut > 0 && end - time < fadeOut) volume *= fadeCurve((end - time) / fadeOut, "smooth")
      audio.volume = Math.min(1, Math.max(0, volume))
      setPlayhead(time)
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }, [file, stop])

  React.useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return { audioRef, playing, playhead, unplayable, play, stop }
}

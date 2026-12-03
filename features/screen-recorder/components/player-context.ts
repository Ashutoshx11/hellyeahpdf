"use client"

import * as React from "react"

import type { ScreenPlayer } from "../lib/player"

/** The preview player, for panels that move the playhead (the transcript). */
export const PlayerContext = React.createContext<ScreenPlayer | null>(null)

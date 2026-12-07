"use client"

import * as React from "react"

import { arrowPath, noteLayout, textLines, wrapNote, type Element } from "../model/board"
import { inkPath } from "../lib/ink"
import { baseline, FONT_FAMILY, fillFor, NOTE_PAPER, NOTE_TEXT, PALETTE, type Theme } from "../model/render"

function Lines({ lines, x, y, size, fill }: { lines: string[]; x: number; y: number; size: number; fill: string }) {
  return (
    <text fontFamily={FONT_FAMILY} fontSize={size} fill={fill} xmlSpace="preserve" className="select-none">
      {lines.map((line, index) => <tspan key={index} x={x} y={y + baseline(size, index)}>{line || " "}</tspan>)}
    </text>
  )
}

/** One element, drawn the way the SVG export draws it. Memoised: an element that didn't change keeps its object. */
export const ElementView = React.memo(function ElementView({ element, theme, faded, hideText }: { element: Element; theme: Theme; faded?: boolean; hideText?: boolean }) {
  const color = PALETTE[theme][element.color]
  const stroke = { stroke: color, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
  const opacity = faded ? 0.3 : undefined
  switch (element.type) {
    case "pen":
      return <path d={inkPath(element.points, element.width)} fill={color} opacity={opacity} />
    case "line":
      return <path d={`M${element.x1} ${element.y1}L${element.x2} ${element.y2}`} fill="none" strokeWidth={element.width} opacity={opacity} {...stroke} />
    case "arrow":
      return <path d={arrowPath(element)} fill="none" strokeWidth={element.width} opacity={opacity} {...stroke} />
    case "rect":
      return <rect x={element.x} y={element.y} width={element.w} height={element.h} rx={3} fill={fillFor(element.fill, color)} strokeWidth={element.width} opacity={opacity} {...stroke} />
    case "ellipse":
      return <ellipse cx={element.x + element.w / 2} cy={element.y + element.h / 2} rx={element.w / 2} ry={element.h / 2} fill={fillFor(element.fill, color)} strokeWidth={element.width} opacity={opacity} {...stroke} />
    case "text":
      return hideText ? null : <g opacity={opacity}><Lines lines={textLines(element.text)} x={element.x} y={element.y} size={element.size} fill={color} /></g>
    case "note":
      return (
        <g opacity={opacity}>
          <rect x={element.x} y={element.y} width={element.w} height={element.h} rx={6} fill={NOTE_PAPER[element.color]} style={{ filter: "drop-shadow(0 2px 3px rgb(0 0 0 / 0.18))" }} />
          {!hideText && <Lines lines={wrapNote(element)} x={element.x + noteLayout.padding} y={element.y + noteLayout.padding} size={element.size} fill={NOTE_TEXT} />}
        </g>
      )
  }
})

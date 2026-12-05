"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, Circle, Copy, Eye, EyeOff, GripVertical, ImageIcon, Lock, LockOpen, Minus, Square, Trash2, Type } from "lucide-react"

import { cn } from "@/lib/utils"

import { moveLayer, stepLayer, updateLayer, type Layer } from "../model/document"
import { duplicateLayers, removeLayers } from "../model/selection"
import type { Editor } from "../hooks/use-editor"
import { IconButton } from "./controls"

function LayerIcon({ layer }: { layer: Layer }) {
  const Icon = layer.type === "image" ? ImageIcon : layer.type === "text" ? Type : layer.shape === "ellipse" ? Circle : layer.shape === "line" ? Minus : Square
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
}

type Reorder = { id: string; startY: number; offset: number; target: number }

/**
 * The layer list, top layer first. Drag the grip (or Alt+↑/↓ on a focused layer) to reorder; ↑/↓ move the
 * selection; Shift-, Ctrl- or ⌘-click adds a layer to the selection or takes it out; F2 or a double-click renames.
 */
export function LayersPanel({ editor }: { editor: Editor }) {
  const doc = editor.doc!
  const rows = [...doc.layers].reverse()
  const [renaming, setRenaming] = React.useState<string | null>(null)
  const [reorder, setReorder] = React.useState<Reorder | null>(null)
  const listRef = React.useRef<HTMLOListElement>(null)
  const focusAfter = React.useRef<string | null>(null)
  const selected = editor.selected
  const selectedIds = editor.selectedIds

  React.useEffect(() => {
    if (!focusAfter.current) return
    const button = listRef.current?.querySelector<HTMLButtonElement>(`[data-layer-select="${focusAfter.current}"]`)
    focusAfter.current = null
    button?.focus()
  })

  const select = (id: string, focus = false) => {
    editor.select(id)
    if (focus) focusAfter.current = id
  }

  function move(id: string, step: number) {
    editor.commit((current) => stepLayer(current, id, step))
    focusAfter.current = id
  }

  function onRowKey(event: React.KeyboardEvent, layer: Layer, index: number) {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()
      const up = event.key === "ArrowUp"
      if (event.altKey) return move(layer.id, up ? 1 : -1)
      const next = rows[index + (up ? -1 : 1)]
      if (next) select(next.id, true)
    } else if (event.key === "F2") {
      event.preventDefault()
      setRenaming(layer.id)
    }
  }

  // Pointer reordering: the row follows the pointer; where it's dropped is decided by row midpoints.
  function startReorder(event: React.PointerEvent, layer: Layer) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    if (!selectedIds.includes(layer.id) || selectedIds.length === 1) editor.select(layer.id)
    setReorder({ id: layer.id, startY: event.clientY, offset: 0, target: rows.indexOf(layer) })
  }

  function moveReorder(event: React.PointerEvent) {
    if (!reorder || !listRef.current) return
    const items = [...listRef.current.querySelectorAll<HTMLElement>("[data-layer-id]")].filter((item) => item.dataset.layerId !== reorder.id)
    const target = items.filter((item) => {
      const rect = item.getBoundingClientRect()
      return rect.top + rect.height / 2 < event.clientY
    }).length
    setReorder({ ...reorder, offset: event.clientY - reorder.startY, target })
  }

  function endReorder() {
    if (!reorder) return
    const current = rows.findIndex((layer) => layer.id === reorder.id)
    if (current !== -1 && reorder.target !== current) editor.commit((value) => moveLayer(value, reorder.id, value.layers.length - 1 - reorder.target))
    focusAfter.current = reorder.id
    setReorder(null)
  }

  return (
    <section aria-labelledby="layers-heading" className="flex min-h-0 flex-col">
      <div className="flex min-h-8 items-center justify-between gap-2 px-4 pt-3 pb-2">
        <h2 id="layers-heading" className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Layers <span className="font-normal tabular-nums">{doc.layers.length}</span></h2>
        <div className="flex items-center" role="group" aria-label={selectedIds.length > 1 ? "Selected layers" : "Selected layer"}>
          <IconButton label="Bring forward" disabled={!selected || doc.layers.at(-1)?.id === selected.id} onClick={() => selected && move(selected.id, 1)}><ArrowUp className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label="Send backward" disabled={!selected || doc.layers[0]?.id === selected.id} onClick={() => selected && move(selected.id, -1)}><ArrowDown className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label={selectedIds.length > 1 ? "Duplicate layers" : "Duplicate layer"} disabled={!selectedIds.length} onClick={() => {
            const result = duplicateLayers(doc, selectedIds)
            if (!result.ids.length) return
            editor.commit(result.doc)
            editor.select(result.ids)
            if (result.ids.length === 1) focusAfter.current = result.ids[0]
          }}><Copy className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label={selectedIds.length > 1 ? "Delete layers" : "Delete layer"} disabled={!editor.selection.some((layer) => !layer.locked)} className="hover:bg-destructive/10 hover:text-destructive" onClick={() => {
            editor.commit((current) => removeLayers(current, selectedIds))
            editor.select(editor.selection.filter((layer) => layer.locked).map((layer) => layer.id))
          }}><Trash2 className="size-3.5" aria-hidden="true" /></IconButton>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-[12px] leading-5 text-muted-foreground">No layers yet. Add an image, text or a shape from the top bar.</p>
      ) : (
        <ol ref={listRef} aria-label="Layers, top first" className="min-h-0 space-y-0.5 overflow-y-auto px-2 pb-3" onPointerMove={moveReorder} onPointerUp={endReorder} onPointerCancel={() => setReorder(null)}>
          {rows.map((layer, index) => {
            const isSelected = selectedIds.includes(layer.id)
            const dragging = reorder?.id === layer.id
            const others = reorder ? rows.filter((item) => item.id !== reorder.id) : []
            const dropAbove = reorder && !dragging && others.indexOf(layer) === reorder.target
            const dropBelow = reorder && !dragging && reorder.target === others.length && others.at(-1)?.id === layer.id
            return (
              <li
                key={layer.id}
                data-layer-id={layer.id}
                data-layer-name={layer.name}
                data-hidden={!layer.visible || undefined}
                className={cn(
                  "relative flex items-center gap-1 rounded-lg border pr-1 transition-colors",
                  isSelected ? "border-foreground/20 bg-foreground/[0.07]" : "border-transparent hover:bg-accent/60",
                  dragging && "z-10 border-border bg-card shadow-lg",
                  !layer.visible && "opacity-60",
                )}
                style={dragging ? { transform: `translateY(${reorder.offset}px)` } : undefined}
              >
                {dropAbove && <span className="absolute inset-x-1 -top-[2px] h-0.5 rounded bg-primary" aria-hidden="true" />}
                {dropBelow && <span className="absolute inset-x-1 -bottom-[2px] h-0.5 rounded bg-primary" aria-hidden="true" />}
                <span
                  className="flex h-11 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/70 active:cursor-grabbing @4xl:h-8"
                  onPointerDown={(event) => startReorder(event, layer)}
                  data-layer-grip={layer.id}
                  title="Drag to reorder (or Alt + ↑/↓)"
                  aria-hidden="true"
                >
                  <GripVertical className="size-3.5" />
                </span>
                <LayerIcon layer={layer} />
                {renaming === layer.id ? (
                  <input
                    autoFocus
                    defaultValue={layer.name}
                    aria-label={`Rename ${layer.name}`}
                    maxLength={120}
                    onBlur={(event) => {
                      const name = event.target.value.trim()
                      if (name && name !== layer.name) editor.commit((current) => updateLayer(current, layer.id, { name }))
                      setRenaming(null)
                      focusAfter.current = layer.id
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur()
                      if (event.key === "Escape") { event.currentTarget.value = layer.name; event.currentTarget.blur() }
                    }}
                    className="h-7 min-w-0 flex-1 rounded-md border border-primary bg-background px-1.5 text-[11px] outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    data-layer-select={layer.id}
                    aria-current={isSelected ? "true" : undefined}
                    aria-label={`${layer.name}, ${layer.type === "shape" ? layer.shape : layer.type} layer${layer.visible ? "" : ", hidden"}${layer.locked ? ", locked" : ""}`}
                    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown F2"
                    onClick={(event) => (event.shiftKey || event.ctrlKey || event.metaKey ? editor.toggleSelected(layer.id) : editor.select(layer.id))}
                    onDoubleClick={() => setRenaming(layer.id)}
                    onKeyDown={(event) => onRowKey(event, layer, index)}
                    className="h-11 min-w-0 flex-1 truncate rounded-md px-1 text-left text-[12px] outline-none @4xl:h-8 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {layer.name}
                  </button>
                )}
                <IconButton label={`${layer.visible ? "Hide" : "Show"} ${layer.name}`} pressed={!layer.visible} className="@4xl:size-7" onClick={() => editor.commit((current) => updateLayer(current, layer.id, { visible: !layer.visible }))}>
                  {layer.visible ? <Eye className="size-3.5" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
                </IconButton>
                <IconButton label={`${layer.locked ? "Unlock" : "Lock"} ${layer.name}`} pressed={layer.locked} className="@4xl:size-7" onClick={() => editor.commit((current) => updateLayer(current, layer.id, { locked: !layer.locked }))}>
                  {layer.locked ? <Lock className="size-3.5" aria-hidden="true" /> : <LockOpen className="size-3.5 opacity-50" aria-hidden="true" />}
                </IconButton>
              </li>
            )
          })}
        </ol>
      )}
      <p className="sr-only">Use the arrow keys to move between layers, Alt with the arrow keys to reorder, and F2 to rename. Shift-click adds a layer to the selection.</p>
    </section>
  )
}

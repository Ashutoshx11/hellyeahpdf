"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
  PiArrowClockwise, PiArrowCounterClockwise, PiArrowUpRight, PiChalkboardSimple, PiCircle, PiCornersOut, PiCursor, PiDownloadSimple,
  PiCursorClick, PiEraser, PiFolderOpen, PiHand, PiKeyboard, PiLineSegment, PiMinus, PiNote, PiPencilSimple, PiPlus, PiRectangle, PiTextT, PiTrash,
  PiUsersThree,
} from "react-icons/pi"

import { barButton, BarDivider, EditorFrame, EditorTopBar } from "@/components/studio-editor/kit"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { notify } from "@/lib/workspace/notify"
import { keepsFilesAfterReload, subscribeToKeepFiles } from "@/lib/workspace/tool-memory"

import { joinLiveBoard, type LiveBoard } from "../lib/collab"
import { exportBoardFile, exportPng, exportSvg } from "../lib/export"
import { readName, subscribeToName, writeName } from "../lib/name"
import { clearBoard, loadBoard, saveBoard } from "../lib/storage"
import {
  addPoint, bounds, COLORS, constrain, FILLS, FONT_SIZES, LIMITS, merge, newId, normalizeRect, NOTE_SIZE, put, readBoardFile, rescale, textBox,
  tombstone, topHit, topZ, translate, unionBounds, visible, WIDTHS, within,
  type Board, type Color, type Element, type Fill, type FontSize, type Point, type Rect, type StrokeWidth,
} from "../model/board"
import { emptyHistory, record, redo, stepFor, undo, type History } from "../model/history"
import { extendTrail, pruneTrail, trailStrokes, type TrailPoint } from "../model/laser"
import { BOARD_BACKGROUND, FONT_FAMILY, NOTE_PAPER, NOTE_TEXT, PALETTE, type Theme } from "../model/render"
import { cleanName, createRoomCode, parseRoomCode, personFor, roomLink, type CursorMessage } from "../model/session"
import { ElementView } from "./element-view"
import { JoinDialog, LiveDialog, LivePill, LONELY_AFTER_MS, personColor, type LiveState, type Person } from "./live-dialog"
import { ShortcutsDialog } from "./shortcuts-dialog"

type Tool = "select" | "hand" | "pen" | "rect" | "ellipse" | "arrow" | "line" | "text" | "note" | "eraser" | "laser"
type Style = { color: Color; noteColor: Color; width: StrokeWidth; fill: Fill; size: FontSize }
type Camera = { x: number; y: number; zoom: number }
type Corner = "nw" | "ne" | "sw" | "se"

type Drag =
  | { kind: "pan"; start: Point; camera: Camera }
  | { kind: "draw"; tool: "pen" | "rect" | "ellipse" | "arrow" | "line"; id: string; start: Point; z: number; points: number[]; written: boolean; before: Board }
  | { kind: "move"; start: Point; originals: Element[]; moved: boolean; before: Board }
  | { kind: "resize"; corner: Corner; from: Rect; originals: Element[]; before: Board }
  | { kind: "marquee"; start: Point; end: Point; base: string[] }
  | { kind: "erase"; ids: Set<string>; before: Board }
  | { kind: "laser" }

const TOOLS: { id: Tool; label: string; key: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "select", label: "Select", key: "V", icon: PiCursor },
  { id: "hand", label: "Hand", key: "H", icon: PiHand },
  { id: "pen", label: "Pen", key: "P", icon: PiPencilSimple },
  { id: "rect", label: "Rectangle", key: "R", icon: PiRectangle },
  { id: "ellipse", label: "Ellipse", key: "O", icon: PiCircle },
  { id: "arrow", label: "Arrow", key: "A", icon: PiArrowUpRight },
  { id: "line", label: "Line", key: "L", icon: PiLineSegment },
  { id: "text", label: "Text", key: "T", icon: PiTextT },
  { id: "note", label: "Sticky note", key: "N", icon: PiNote },
  { id: "eraser", label: "Eraser", key: "E", icon: PiEraser },
  { id: "laser", label: "Laser pointer", key: "K", icon: PiCursorClick },
]
const TOOL_KEYS = new Map(TOOLS.map((tool) => [tool.key.toLowerCase(), tool.id]))
const COLOR_NAMES: Record<Color, string> = { ink: "Ink", gray: "Gray", red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", violet: "Violet" }
const WIDTH_NAMES: Record<StrokeWidth, string> = { 2: "Thin", 4: "Medium", 8: "Bold" }
const SIZE_NAMES: Record<FontSize, string> = { 16: "S", 24: "M", 36: "L", 56: "XL" }
const FILL_NAMES: Record<Fill, string> = { none: "No fill", tint: "Tint", solid: "Solid" }
const MIN_ZOOM = 0.1
const MAX_ZOOM = 4
/** How often live changes and cursors go out while dragging. */
const SEND_EVERY_MS = 50
/** A laser stroke goes out more often, so it looks as smooth on other screens. */
const LASER_EVERY_MS = 30
const ME = "me"

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

export function WhiteboardPage({ route }: { route: WorkspaceRoute }) {
  const { resolvedTheme } = useTheme()
  // The server can't know the theme. Until the page is running here, draw as the server did, so hydration matches;
  // otherwise React keeps the server's colours on the board.
  const hydrated = React.useSyncExternalStore(subscribeNothing, () => true, () => false)
  const theme: Theme = hydrated && resolvedTheme === "light" ? "light" : "dark"
  const keepFiles = React.useSyncExternalStore(subscribeToKeepFiles, keepsFilesAfterReload, () => true)

  // ——— State. Handlers read the refs, so a burst of pointer events never sees a stale board. ———
  const [by] = React.useState(() => newId())
  const [board, setBoardState] = React.useState<Board>({})
  const boardRef = React.useRef<Board>({})
  const [history, setHistoryState] = React.useState<History>(emptyHistory)
  const historyRef = React.useRef<History>(emptyHistory)
  const [tool, setTool] = React.useState<Tool>("pen")
  const [style, setStyle] = React.useState<Style>({ color: "ink", noteColor: "yellow", width: 4, fill: "none", size: 24 })
  const [selection, setSelectionState] = React.useState<string[]>([])
  const selectionRef = React.useRef<string[]>([])
  const [camera, setCameraState] = React.useState<Camera>({ x: 0, y: 0, zoom: 1 })
  const cameraRef = React.useRef<Camera>({ x: 0, y: 0, zoom: 1 })
  const [drag, setDragState] = React.useState<Drag | null>(null)
  const dragRef = React.useRef<Drag | null>(null)
  const [editing, setEditingState] = React.useState<{ id: string; before: Board } | null>(null)
  const editingRef = React.useRef<{ id: string; before: Board } | null>(null)
  const [loaded, setLoaded] = React.useState(false)
  const [spaceHeld, setSpaceHeld] = React.useState(false)
  const [live, setLive] = React.useState<LiveState>({ phase: "off" })
  const liveRef = React.useRef<LiveBoard | null>(null)
  const [liveOpen, setLiveOpen] = React.useState(false)
  const [joinCode, setJoinCode] = React.useState<string | null>(null)
  const [cursors, setCursors] = React.useState<Record<string, Point>>({})
  // Your name on live boards, remembered in this browser.
  const name = React.useSyncExternalStore(subscribeToName, readName, () => "")
  /** Names people gave themselves, by peer id (they can arrive before or after the person shows up). */
  const names = React.useRef(new Map<string, string | null>())
  const [helpOpen, setHelpOpen] = React.useState(false)
  /** On a phone the style panel folds into a button, so it doesn't cover the board. */
  const [styleOpen, setStyleOpen] = React.useState(false)
  /** A guest's own board, kept aside while they're on someone else's. */
  const privateBoard = React.useRef<{ board: Board; history: History } | null>(null)
  const clipboard = React.useRef<Element[]>([])
  const stageRef = React.useRef<HTMLDivElement>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)

  const setBoard = React.useCallback((next: Board) => { boardRef.current = next; setBoardState(next) }, [])
  const setHistory = React.useCallback((next: History) => { historyRef.current = next; setHistoryState(next) }, [])
  const setSelection = React.useCallback((next: string[]) => { selectionRef.current = next; setSelectionState(next) }, [])
  const setCamera = React.useCallback((next: Camera) => { cameraRef.current = next; setCameraState(next) }, [])
  const setDrag = React.useCallback((next: Drag | null) => { dragRef.current = next; setDragState(next) }, [])
  const setEditing = React.useCallback((next: { id: string; before: Board } | null) => { editingRef.current = next; setEditingState(next) }, [])

  const nameOf = React.useCallback((peerId: string) => names.current.get(peerId) ?? personFor(peerId).name, [])

  // ——— Laser trails (this person's is ME), redrawn every frame until they've faded ———
  const trails = React.useRef(new Map<string, readonly TrailPoint[]>())
  const [laser, setLaser] = React.useState<{ now: number; trails: [string, readonly TrailPoint[]][] }>({ now: 0, trails: [] })
  const laserLoop = React.useRef<number | undefined>(undefined)
  const addLaser = React.useCallback((who: string, point: Point) => {
    trails.current.set(who, extendTrail(trails.current.get(who) ?? [], point, performance.now()))
    if (laserLoop.current !== undefined) return
    const step = () => {
      const now = performance.now()
      for (const [id, trail] of trails.current) {
        const left = pruneTrail(trail, now)
        if (left.length) trails.current.set(id, left)
        else trails.current.delete(id)
      }
      setLaser({ now, trails: [...trails.current] })
      laserLoop.current = trails.current.size ? requestAnimationFrame(step) : undefined
    }
    laserLoop.current = requestAnimationFrame(step)
  }, [])
  React.useEffect(() => () => { if (laserLoop.current !== undefined) cancelAnimationFrame(laserLoop.current) }, [])

  // ——— Sending to the people on a live board: changes pile up and go out together. ———
  const pending = React.useRef(new Map<string, Element>())
  const sendTimer = React.useRef<number | undefined>(undefined)
  const flush = React.useCallback(() => {
    window.clearTimeout(sendTimer.current)
    sendTimer.current = undefined
    if (pending.current.size && liveRef.current) liveRef.current.send([...pending.current.values()])
    pending.current.clear()
  }, [])
  const queue = React.useCallback((elements: readonly Element[], now: boolean) => {
    if (!liveRef.current) return
    for (const element of elements) pending.current.set(element.id, element)
    if (now) flush()
    else sendTimer.current ??= window.setTimeout(flush, SEND_EVERY_MS)
  }, [flush])

  /**
   * Every change made here goes through this: each element gets a new version, lands on the board and goes to the
   * live board. `before` (the board when the change started) records an undo step; leave it out for in-between frames.
   */
  const write = React.useCallback((elements: readonly Element[], { before, final = true }: { before?: Board; final?: boolean } = {}) => {
    const current = boardRef.current
    let room = LIMITS.elements - Object.keys(current).length
    const stamped: Element[] = []
    for (const element of elements) {
      const existing = current[element.id]
      if (!existing && room-- <= 0) continue
      stamped.push({ ...element, v: (existing?.v ?? 0) + 1, by })
    }
    if (stamped.length < elements.length) notify.error("This board is full", { id: "board-full", description: `A board holds up to ${LIMITS.elements.toLocaleString()} things. Remove some to add more.` })
    if (!stamped.length) return []
    setBoard(put(current, stamped))
    if (before) setHistory(record(historyRef.current, stepFor(before, stamped)))
    queue(stamped, final)
    return stamped
  }, [by, queue, setBoard, setHistory])

  // ——— Coordinates ———
  const toWorld = React.useCallback((clientX: number, clientY: number): Point => {
    const box = stageRef.current!.getBoundingClientRect()
    const { x, y, zoom } = cameraRef.current
    return { x: (clientX - box.left - x) / zoom, y: (clientY - box.top - y) / zoom }
  }, [])

  const zoomAt = React.useCallback((zoom: number, screen?: Point) => {
    const stage = stageRef.current
    if (!stage) return
    const { x, y, zoom: old } = cameraRef.current
    const next = clampZoom(zoom)
    const at = screen ?? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }
    setCamera({ zoom: next, x: at.x - ((at.x - x) / old) * next, y: at.y - ((at.y - y) / old) * next })
  }, [setCamera])

  /** Frames everything that's drawn (or the origin when nothing is). */
  const fit = React.useCallback((target: Board = boardRef.current) => {
    const stage = stageRef.current
    if (!stage) return
    const area = unionBounds(visible(target))
    if (!area) return setCamera({ x: stage.clientWidth / 2, y: stage.clientHeight / 2, zoom: 1 })
    const zoom = clampZoom(Math.min(1, (stage.clientWidth - 120) / Math.max(1, area.w), (stage.clientHeight - 120) / Math.max(1, area.h)))
    setCamera({ zoom, x: stage.clientWidth / 2 - (area.x + area.w / 2) * zoom, y: stage.clientHeight / 2 - (area.y + area.h / 2) * zoom })
  }, [setCamera])

  // ——— Loading, autosave, and a board link ———
  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const saved = keepsFilesAfterReload() ? await loadBoard().catch(() => null) : null
      if (cancelled) return
      if (saved) setBoard(saved)
      fit(saved ?? {})
      setLoaded(true)
      const code = parseRoomCode(window.location.hash)
      if (code) setJoinCode(code)
    })()
    return () => { cancelled = true }
  }, [fit, setBoard])

  // A board link opened in a tab that's already here only changes the #, which doesn't reload the page.
  React.useEffect(() => {
    const onHash = () => {
      const code = parseRoomCode(window.location.hash)
      if (code) setJoinCode(code)
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  const isGuest = live.phase !== "off" && live.role === "guest"
  React.useEffect(() => {
    // A guest's view is someone else's board: it isn't saved over the guest's own.
    if (!loaded || !keepFiles || isGuest) return
    const timer = window.setTimeout(() => void saveBoard(board).catch(() => undefined), 400)
    return () => window.clearTimeout(timer)
  }, [board, loaded, keepFiles, isGuest])
  React.useEffect(() => {
    if (!keepFiles) void clearBoard().catch(() => undefined)
  }, [keepFiles])

  // ——— Live board ———
  const startLive = React.useCallback(async (code: string, role: "host" | "guest") => {
    const link = roomLink(window.location.origin, code)
    setLive({ phase: "connecting", code, link, role, people: [], startedAt: Date.now() })
    try {
      const room = await joinLiveBoard(code, {
        joined: (peerId) => {
          setLive((state) => state.phase === "off" || state.people.some((person) => person.id === peerId) ? state : { ...state, phase: "live", people: [...state.people, { id: peerId, ...personFor(peerId), name: nameOf(peerId) }] })
          // Catch the newcomer up with what's on the board (only what's visible: what someone deleted isn't sent),
          // and say who's here.
          liveRef.current?.send(visible(boardRef.current), peerId)
          liveRef.current?.hello(cleanName(readName()), peerId)
          // Their name follows a moment after they connect; wait for it so the message doesn't name an animal.
          window.setTimeout(() => notify.info(`${nameOf(peerId)} joined the board`, { id: `joined-${peerId}` }), 600)
        },
        left: (peerId) => {
          notify.info(`${nameOf(peerId)} left the board`, { id: `left-${peerId}` })
          names.current.delete(peerId)
          trails.current.delete(peerId)
          setLive((state) => state.phase === "off" ? state : { ...state, people: state.people.filter((person) => person.id !== peerId) })
          setCursors((all) => without(all, peerId))
        },
        named: (given, peerId) => {
          names.current.set(peerId, given)
          setLive((state) => state.phase === "off" ? state : { ...state, people: state.people.map((person) => person.id === peerId ? { ...person, name: nameOf(peerId) } : person) })
        },
        elements: (elements) => {
          const { board: next, changed } = merge(boardRef.current, elements)
          if (!changed.length) return
          setBoard(next)
          const removed = new Set(changed.filter((element) => element.deleted).map((element) => element.id))
          if (removed.size && selectionRef.current.some((id) => removed.has(id))) setSelection(selectionRef.current.filter((id) => !removed.has(id)))
        },
        cursor: (cursor: CursorMessage, peerId) => {
          if (cursor?.laser) addLaser(peerId, cursor)
          setCursors((all) => (cursor ? { ...all, [peerId]: { x: cursor.x, y: cursor.y } } : without(all, peerId)))
        },
        problem: (message) => notify.error("Live board", { id: "live-problem", description: message }),
      })
      liveRef.current = room
      setLive((state) => state.phase === "connecting" ? { ...state, phase: "live" } : state)
    } catch {
      setLive({ phase: "off" })
      notify.error("Couldn’t start the live board", { description: "Check your internet connection and try again." })
    }
  }, [addLaser, nameOf, setBoard, setSelection])

  const leaveLive = React.useCallback((keepCopy: boolean) => {
    flush()
    void liveRef.current?.leave().catch(() => undefined)
    liveRef.current = null
    const wasGuest = live.phase !== "off" && live.role === "guest"
    setLive({ phase: "off" })
    setCursors({})
    names.current.clear()
    setLiveOpen(false)
    if (window.location.hash.includes("join=")) clearJoinHash()
    if (wasGuest) {
      const own = privateBoard.current
      privateBoard.current = null
      setSelection([])
      if (keepCopy) {
        // Their board becomes this person's own, with fresh ownership of every element.
        setHistory(emptyHistory)
        setBoard(Object.fromEntries(visible(boardRef.current).map((element) => [element.id, { ...element, v: 1, by }])))
        notify.success("Kept a copy of the board")
      } else {
        setBoard(own?.board ?? {})
        setHistory(own?.history ?? emptyHistory)
      }
      fit()
    }
  }, [by, fit, flush, live, setBoard, setHistory, setSelection])

  React.useEffect(() => () => { void liveRef.current?.leave().catch(() => undefined) }, [])

  const joinFromLink = () => {
    const code = joinCode
    setJoinCode(null)
    if (!code) return
    if (live.phase !== "off") leaveLive(false)
    privateBoard.current = { board: boardRef.current, history: historyRef.current }
    setBoard({})
    setHistory(emptyHistory)
    setSelection([])
    void startLive(code, "guest").then(() => fit())
  }

  // A guest who finds nobody gets told what to check, once.
  const guestWaiting = live.phase !== "off" && live.role === "guest" && live.people.length === 0
  React.useEffect(() => {
    if (!guestWaiting) return
    const timer = window.setTimeout(() => notify.info("Still looking for the board", {
      id: "lonely", duration: 10_000,
      description: "Check the board is still live on the other device. On different networks, a VPN or strict Wi-Fi can get in the way; the same Wi-Fi works best.",
    }), LONELY_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [guestWaiting])

  // A new name goes out once typing pauses.
  const livePhase = live.phase
  React.useEffect(() => {
    if (livePhase !== "live") return
    const timer = window.setTimeout(() => liveRef.current?.hello(cleanName(name)), 400)
    return () => window.clearTimeout(timer)
  }, [name, livePhase])

  /** Jumps the view to where someone's pointer is. */
  const findPerson = (personId: string) => {
    const at = cursors[personId]
    const stage = stageRef.current
    if (!at || !stage) return
    const { zoom } = cameraRef.current
    setCamera({ zoom, x: stage.clientWidth / 2 - at.x * zoom, y: stage.clientHeight / 2 - at.y * zoom })
    setLiveOpen(false)
  }

  const lastCursor = React.useRef(0)
  const sendCursor = (point: Point | null, laser = false) => {
    if (!liveRef.current) return
    const now = performance.now()
    if (point && now - lastCursor.current < (laser ? LASER_EVERY_MS : SEND_EVERY_MS)) return
    lastCursor.current = now
    liveRef.current.cursor(point && { x: Math.round(point.x), y: Math.round(point.y), ...(laser ? { laser: true as const } : {}) })
  }

  // ——— Editing helpers ———
  const selected = React.useMemo(() => selection.map((id) => board[id]).filter((element): element is Element => Boolean(element && !element.deleted)), [board, selection])
  const selectionBox = React.useMemo(() => (selected.length ? unionBounds(selected) : null), [selected])

  const deleteSelection = React.useCallback(() => {
    const before = boardRef.current
    const doomed = selectionRef.current.map((id) => before[id]).filter((element) => element && !element.deleted)
    if (!doomed.length) return
    write(doomed.map((element) => tombstone(element, by)), { before })
    setSelection([])
  }, [by, setSelection, write])

  const restyle = (patch: Partial<Style>) => {
    setStyle((current) => ({ ...current, ...patch }))
    const before = boardRef.current
    const changes = selectionRef.current.map((id) => before[id]).filter((element) => element && !element.deleted).flatMap((element): Element[] => {
      if (patch.color && element.type !== "note") return [{ ...element, color: patch.color }]
      if (patch.noteColor && element.type === "note") return [{ ...element, color: patch.noteColor }]
      if (patch.width && "width" in element) return [{ ...element, width: patch.width } as Element]
      if (patch.fill && (element.type === "rect" || element.type === "ellipse")) return [{ ...element, fill: patch.fill }]
      if (patch.size && (element.type === "text" || element.type === "note")) return [{ ...element, size: patch.size }]
      return []
    })
    if (changes.length) write(changes, { before })
  }

  const doUndo = React.useCallback(() => {
    const result = undo(historyRef.current, boardRef.current, by)
    if (!result) return
    setHistory(result.history)
    setBoard(put(boardRef.current, result.changes))
    queue(result.changes, true)
    setSelection(selectionRef.current.filter((id) => !boardRef.current[id]?.deleted))
  }, [by, queue, setBoard, setHistory, setSelection])

  const doRedo = React.useCallback(() => {
    const result = redo(historyRef.current, boardRef.current, by)
    if (!result) return
    setHistory(result.history)
    setBoard(put(boardRef.current, result.changes))
    queue(result.changes, true)
  }, [by, queue, setBoard, setHistory])

  /** Copies of elements with new ids, placed on top and shifted by `offset`. */
  const cloneAll = React.useCallback((elements: readonly Element[], offset: number) => {
    let z = topZ(boardRef.current)
    return [...elements].sort((a, b) => a.z - b.z).map((element) => ({ ...translate(element, offset, offset), id: newId(), z: ++z, v: 0, by }))
  }, [by])

  const finishEditing = React.useCallback(() => {
    // Read from the ref: a blur and a click can both end the same edit, and only the first may.
    const session = editingRef.current
    if (!session) return
    setEditing(null)
    const element = boardRef.current[session.id]
    if (!element || element.deleted || (element.type !== "text" && element.type !== "note")) return
    const existed = session.before[session.id] && !session.before[session.id].deleted
    if (element.type === "text" && !element.text.trim()) {
      // An empty text box is nothing: take it away again (no undo step for something that never was).
      write([tombstone(element, by)], existed ? { before: session.before } : {})
      return
    }
    write([element], { before: session.before })
    setTool("select")
  }, [by, setEditing, write])

  const startEditing = (element: Element, before: Board = boardRef.current) => {
    if (element.type !== "text" && element.type !== "note") return
    setSelection([element.id])
    setEditing({ id: element.id, before })
  }

  // ——— Pointer input ———
  const pointers = React.useRef(new Map<number, Point>())
  const pinch = React.useRef<{ distance: number; mid: Point; camera: Camera } | null>(null)
  const screenPoint = (event: { clientX: number; clientY: number }): Point => {
    const box = stageRef.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  const cornerAt = (p: Point): Corner | null => {
    if (!selectionBox || tool !== "select") return null
    const reach = 9 / cameraRef.current.zoom
    const { x, y, w, h } = selectionBox
    const corners: [Corner, number, number][] = [["nw", x, y], ["ne", x + w, y], ["sw", x, y + h], ["se", x + w, y + h]]
    return corners.find(([, cx, cy]) => Math.abs(p.x - cx) <= reach && Math.abs(p.y - cy) <= reach)?.[0] ?? null
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement) return
    // The board isn't a text field: keep the browser from moving focus (it would close a text box that opens now),
    // and let go of a toolbar button that kept focus, so Space and Enter don't press it again.
    event.preventDefault()
    if (editingRef.current) finishEditing()
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
    stageRef.current?.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, screenPoint(event))
    if (pointers.current.size === 2) {
      // Two fingers: pinch to zoom and pan; whatever the first finger started is dropped.
      const current = dragRef.current
      setDrag(null)
      if (current?.kind === "draw" && current.written) write([tombstone(boardRef.current[current.id], by)])
      else if (current) finishDrag(current)
      const [a, b] = [...pointers.current.values()]
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, camera: cameraRef.current }
      return
    }
    if (pointers.current.size > 2) return
    setStyleOpen(false)
    const p = toWorld(event.clientX, event.clientY)
    const zoom = cameraRef.current.zoom
    const before = boardRef.current

    if (event.button === 1 || tool === "hand" || spaceHeld) {
      setDrag({ kind: "pan", start: screenPoint(event), camera: cameraRef.current })
      return
    }
    if (event.button !== 0) return

    switch (tool) {
      case "select": {
        const corner = cornerAt(p)
        if (corner && selectionBox) {
          setDrag({ kind: "resize", corner, from: selectionBox, originals: selected, before })
          return
        }
        const hit = topHit(before, p, 6 / zoom)
        if (hit) {
          const already = selectionRef.current.includes(hit.id)
          if (event.shiftKey) {
            setSelection(already ? selectionRef.current.filter((id) => id !== hit.id) : [...selectionRef.current, hit.id])
            return
          }
          const ids = already ? selectionRef.current : [hit.id]
          setSelection(ids)
          setDrag({ kind: "move", start: p, originals: ids.map((id) => before[id]).filter(Boolean), moved: false, before })
        } else {
          setDrag({ kind: "marquee", start: p, end: p, base: event.shiftKey ? selectionRef.current : [] })
          if (!event.shiftKey) setSelection([])
        }
        return
      }
      case "pen": case "rect": case "ellipse": case "arrow": case "line": {
        const id = newId()
        const z = topZ(before) + 1
        setSelection([])
        const drawing: Drag = { kind: "draw", tool, id, start: p, z, points: addPoint([], p, 0), written: false, before }
        setDrag(drawing)
        if (tool === "pen") {
          write([{ id, v: 0, by, z, color: style.color, type: "pen", width: style.width, points: drawing.points }], { final: false })
          setDrag({ ...drawing, written: true })
        }
        return
      }
      case "text": case "note": {
        const hit = topHit(before, p, 6 / zoom)
        if (hit && (hit.type === "text" || hit.type === "note")) return startEditing(hit)
        const z = topZ(before) + 1
        const element: Element = tool === "text"
          ? { id: newId(), v: 0, by, z, color: style.color, type: "text", size: style.size, x: p.x, y: p.y - style.size * 0.6, text: "" }
          : { id: newId(), v: 0, by, z, color: style.noteColor, type: "note", size: Math.min(style.size, 36) as FontSize, x: p.x - NOTE_SIZE / 2, y: p.y - NOTE_SIZE / 2, w: NOTE_SIZE, h: NOTE_SIZE, text: "" }
        const [written] = write([element], { final: true })
        if (written) startEditing(written, before)
        return
      }
      case "eraser": {
        const hit = topHit(before, p, 8 / zoom)
        setDrag({ kind: "erase", ids: new Set(hit ? [hit.id] : []), before })
        return
      }
      case "laser": {
        setDrag({ kind: "laser" })
        addLaser(ME, p)
        sendCursor(p, true)
        return
      }
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const screen = screenPoint(event)
    const p = toWorld(event.clientX, event.clientY)
    const lasering = dragRef.current?.kind === "laser"
    if (lasering) addLaser(ME, p)
    sendCursor(p, lasering)
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, screen)
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const start = pinch.current
      const zoom = clampZoom(start.camera.zoom * (distance / Math.max(1, start.distance)))
      // Keep the world point that was under the fingers' midpoint under it.
      const wx = (start.mid.x - start.camera.x) / start.camera.zoom, wy = (start.mid.y - start.camera.y) / start.camera.zoom
      setCamera({ zoom, x: mid.x - wx * zoom, y: mid.y - wy * zoom })
      return
    }
    const current = dragRef.current
    if (!current) return
    const zoom = cameraRef.current.zoom
    switch (current.kind) {
      case "pan":
        setCamera({ ...current.camera, x: current.camera.x + screen.x - current.start.x, y: current.camera.y + screen.y - current.start.y })
        return
      case "draw": {
        const { tool: shape, id, start, z } = current
        if (shape === "pen") {
          const points = addPoint(current.points, p, 1.5 / zoom)
          if (points === current.points) return
          setDrag({ ...current, points })
          write([{ ...(boardRef.current[id] as Element & { type: "pen" }), points }], { final: false })
          return
        }
        const end = event.shiftKey ? constrain(start, p, shape) : p
        if (!current.written && Math.hypot(end.x - start.x, end.y - start.y) < 4 / zoom) return
        const base = { id, v: 0, by, z, color: style.color, width: style.width }
        const element: Element = shape === "rect" || shape === "ellipse"
          ? { ...base, type: shape, fill: style.fill, ...normalizeRect(start, end) }
          : { ...base, type: shape, x1: start.x, y1: start.y, x2: end.x, y2: end.y }
        write([element], { final: false })
        if (!current.written) setDrag({ ...current, written: true })
        return
      }
      case "move": {
        const dx = p.x - current.start.x, dy = p.y - current.start.y
        if (!current.moved && Math.hypot(dx, dy) * zoom < 3) return
        if (!current.moved) setDrag({ ...current, moved: true })
        write(current.originals.map((element) => translate(element, dx, dy)), { final: false })
        return
      }
      case "resize": {
        const { from, corner } = current
        const fixed = { x: corner.includes("w") ? from.x + from.w : from.x, y: corner.includes("n") ? from.y + from.h : from.y }
        let end = p
        if (event.shiftKey && from.w && from.h) {
          const scale = Math.max(Math.abs(p.x - fixed.x) / from.w, Math.abs(p.y - fixed.y) / from.h)
          end = { x: fixed.x + Math.sign(p.x - fixed.x || 1) * from.w * scale, y: fixed.y + Math.sign(p.y - fixed.y || 1) * from.h * scale }
        }
        const to = normalizeRect(fixed, end)
        if (to.w < 2 && to.h < 2) return
        write(current.originals.map((element) => rescale(element, from, to)), { final: false })
        return
      }
      case "marquee": {
        const next = { ...current, end: p }
        setDrag(next)
        const picked = within(boardRef.current, normalizeRect(current.start, p)).map((element) => element.id)
        setSelection([...new Set([...current.base, ...picked])])
        return
      }
      case "erase": {
        const hit = topHit(boardRef.current, p, 8 / zoom)
        if (hit && !current.ids.has(hit.id)) setDrag({ ...current, ids: new Set([...current.ids, hit.id]) })
        return
      }
    }
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId)
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null
      return
    }
    const current = dragRef.current
    setDrag(null)
    if (current) finishDrag(current)
  }

  /** Ends a drag: what it changed becomes one undo step. */
  const finishDrag = (current: Drag) => {
    const board = boardRef.current
    switch (current.kind) {
      case "draw":
        if (current.written && board[current.id]) write([board[current.id]], { before: current.before })
        return
      case "move":
      case "resize": {
        const touched = current.originals.map((element) => board[element.id]).filter((element) => element && !element.deleted)
        if (current.kind === "move" && !current.moved) return
        if (touched.length) write(touched, { before: current.before })
        return
      }
      case "erase": {
        const doomed = [...current.ids].map((id) => board[id]).filter((element) => element && !element.deleted)
        if (doomed.length) write(doomed.map((element) => tombstone(element, by)), { before: current.before })
        return
      }
    }
  }

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== "select" || event.target instanceof HTMLTextAreaElement) return
    const p = toWorld(event.clientX, event.clientY)
    const hit = topHit(boardRef.current, p, 6 / cameraRef.current.zoom)
    if (hit) return startEditing(hit)
    // Double-clicking empty board starts a text box there.
    const before = boardRef.current
    const [written] = write([{ id: newId(), v: 0, by, z: topZ(before) + 1, color: style.color, type: "text", size: style.size, x: p.x, y: p.y - style.size * 0.6, text: "" }])
    if (written) startEditing(written, before)
  }

  // Scrolling pans; pinching on a trackpad (or Ctrl + wheel) zooms around the pointer. Needs a non-passive listener.
  React.useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      if (isTyping(event.target)) return
      event.preventDefault()
      const box = stage.getBoundingClientRect()
      const camera = cameraRef.current
      if (event.ctrlKey || event.metaKey) {
        zoomAt(camera.zoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX - box.left, y: event.clientY - box.top })
      } else {
        const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX
        const dy = event.shiftKey && !event.deltaX ? 0 : event.deltaY
        setCamera({ ...camera, x: camera.x - dx, y: camera.y - dy })
      }
    }
    stage.addEventListener("wheel", onWheel, { passive: false })
    return () => stage.removeEventListener("wheel", onWheel)
  }, [setCamera, zoomAt])

  // ——— Keyboard ———
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target) || document.querySelector('[role="dialog"]')) return
      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (key === " " && !mod && !(event.target instanceof HTMLButtonElement)) {
        if (!event.repeat) setSpaceHeld(true)
        event.preventDefault()
        return
      }
      if (mod && key === "z") { event.preventDefault(); return event.shiftKey ? doRedo() : doUndo() }
      if (mod && key === "y") { event.preventDefault(); return doRedo() }
      if (mod && key === "a") { event.preventDefault(); setTool("select"); return setSelection(visible(boardRef.current).map((element) => element.id)) }
      if (mod && (key === "c" || key === "x")) {
        const picked = selectionRef.current.map((id) => boardRef.current[id]).filter((element) => element && !element.deleted)
        if (!picked.length) return
        event.preventDefault()
        clipboard.current = picked
        if (key === "x") deleteSelection()
        return
      }
      if (mod && key === "v" && clipboard.current.length) {
        event.preventDefault()
        const before = boardRef.current
        const written = write(cloneAll(clipboard.current, 24), { before })
        clipboard.current = written
        setTool("select")
        return setSelection(written.map((element) => element.id))
      }
      if (mod && key === "d") {
        event.preventDefault()
        const picked = selectionRef.current.map((id) => boardRef.current[id]).filter((element) => element && !element.deleted)
        if (!picked.length) return
        const written = write(cloneAll(picked, 24), { before: boardRef.current })
        return setSelection(written.map((element) => element.id))
      }
      if (mod && (key === "=" || key === "+")) { event.preventDefault(); return zoomAt(cameraRef.current.zoom * 1.2) }
      if (mod && key === "-") { event.preventDefault(); return zoomAt(cameraRef.current.zoom / 1.2) }
      if (mod && key === "0") { event.preventDefault(); return zoomAt(1) }
      if (mod || event.altKey) return
      if (event.shiftKey && key === "!") return fit()
      if (key === "?") { event.preventDefault(); return setHelpOpen(true) }
      if (key === "delete" || key === "backspace") { event.preventDefault(); return deleteSelection() }
      if (key === "escape") { setSelection([]); return setTool("select") }
      if (key.startsWith("arrow") && selectionRef.current.length) {
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0
        const before = boardRef.current
        return write(selectionRef.current.map((id) => before[id]).filter((element) => element && !element.deleted).map((element) => translate(element, dx, dy)), { before })
      }
      const next = TOOL_KEYS.get(key)
      if (next) { setTool(next); if (next !== "select") setSelection([]) }
    }
    const onKeyUp = (event: KeyboardEvent) => { if (event.key === " ") setSpaceHeld(false) }
    const onBlur = () => setSpaceHeld(false)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [cloneAll, deleteSelection, doRedo, doUndo, fit, setSelection, write, zoomAt])

  // ——— Files ———
  const items = React.useMemo(() => visible(board), [board])
  const download = async (kind: "png" | "svg" | "board") => {
    try {
      const blob = kind === "png" ? await exportPng(boardRef.current, theme) : kind === "svg" ? exportSvg(boardRef.current, theme) : exportBoardFile(boardRef.current)
      if (!blob) return notify.info("Nothing to export yet", { description: "Draw something first." })
      downloadPdfArtifact(blob, kind === "board" ? "whiteboard.json" : `whiteboard.${kind}`)
    } catch {
      notify.error("Couldn’t export the board", { description: "Try again, or export as SVG." })
    }
  }

  const openFile = async (file: File) => {
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error("This file is too big to be a whiteboard.")
      const opened = readBoardFile(JSON.parse(await file.text()))
      const before = boardRef.current
      // Opening replaces what's here, as one step that Undo takes back.
      const gone = visible(before).map((element) => tombstone(element, by))
      let z = topZ(before)
      const added = visible(opened).map((element) => ({ ...element, id: newId(), z: ++z, v: 0, by }))
      write([...gone, ...added], { before })
      setSelection([])
      fit(boardRef.current)
      notify.success("Opened board", { description: `${file.name} · press Ctrl+Z to undo` })
    } catch (error) {
      notify.error("Couldn’t open that file", { description: error instanceof SyntaxError ? "This isn’t a whiteboard file." : error instanceof Error ? error.message : undefined })
    }
  }

  const clearAll = () => {
    const before = boardRef.current
    const doomed = visible(before)
    if (!doomed.length) return
    write(doomed.map((element) => tombstone(element, by)), { before })
    setSelection([])
    notify.success("Board cleared", { description: "Press Ctrl+Z to bring it back." })
  }

  // ——— Drawing ———
  const editingElement = editing ? board[editing.id] : undefined
  const erasing = drag?.kind === "erase" ? drag.ids : null
  const marquee = drag?.kind === "marquee" ? normalizeRect(drag.start, drag.end) : null
  const handle = 8 / camera.zoom
  const people: Person[] = live.phase === "off" ? [] : live.people
  const cursorFor = spaceHeld || drag?.kind === "pan" ? (drag?.kind === "pan" ? "grabbing" : "grab")
    : tool === "hand" ? "grab" : tool === "select" ? "default" : tool === "text" ? "text" : "crosshair"
  const showStyle = (tool !== "select" && tool !== "hand" && tool !== "eraser" && tool !== "laser") || selected.length > 0

  const styleFor = selected.length ? new Set(selected.map((element) => element.type)) : new Set([tool])
  const hasNotes = styleFor.has("note")
  const hasStroke = ["pen", "rect", "ellipse", "arrow", "line"].some((type) => styleFor.has(type as Tool))
  const hasFill = styleFor.has("rect") || styleFor.has("ellipse")
  const hasText = styleFor.has("text") || styleFor.has("note")
  const onlyNotes = hasNotes && !hasStroke && !styleFor.has("text")
  // With something selected the panel shows its look (the first item that has each setting), else what's next drawn.
  const shown: Style = { ...style }
  for (const element of [...selected].reverse()) {
    if (element.type === "note") shown.noteColor = element.color
    else shown.color = element.color
    if ("width" in element) shown.width = element.width
    if (element.type === "rect" || element.type === "ellipse") shown.fill = element.fill
    if (element.type === "text" || element.type === "note") shown.size = element.size
  }

  const subtitle = live.phase === "live" ? `Live · ${people.length + 1} ${people.length ? "people" : "person"}` : live.phase === "connecting" ? "Connecting…"
    : `${items.length} ${items.length === 1 ? "item" : "items"}${keepFiles ? "" : " · not kept after reload"}`

  return (
    <EditorFrame
      testId="whiteboard"
      layoutId="whiteboard"
      fill
      topBar={
        <EditorTopBar
          icon={PiChalkboardSimple}
          title={route.title}
          subtitle={subtitle}
          start={<>
            <button type="button" className={barButton()} onClick={doUndo} disabled={!history.past.length} aria-label="Undo" title="Undo (Ctrl Z)"><PiArrowCounterClockwise className="size-4" /></button>
            <button type="button" className={barButton()} onClick={doRedo} disabled={!history.future.length} aria-label="Redo" title="Redo (Ctrl Shift Z)"><PiArrowClockwise className="size-4" /></button>
          </>}
          center={
            <div role="toolbar" aria-label="Tools" className="flex items-center gap-0.5 overflow-x-auto rounded-xl bg-foreground/[0.04] p-0.5 ring-1 ring-inset ring-border/60">
              {TOOLS.map(({ id, label, key, icon: Icon }) => (
                <button key={id} type="button" aria-label={label} aria-pressed={tool === id} title={`${label} (${key})`}
                  onClick={() => { setTool(id); if (id !== "select") setSelection([]) }}
                  className={cn("flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-8",
                    tool === id && "bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.1),0_0_0_1px_var(--border)] dark:bg-foreground/[0.12]")}>
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          }
          end={<>
            <button type="button" className={barButton("outline")} onClick={() => setLiveOpen(true)} aria-haspopup="dialog">
              {/* Same label before and after going live, so the toolbar beside it doesn't shift; the dot says it's live. */}
              <span className="relative flex">
                <PiUsersThree className="size-4" />
                {live.phase !== "off" && <span className={cn("absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-background", live.phase === "live" ? "bg-emerald-500" : "bg-amber-500")} aria-hidden="true" />}
              </span>
              <span className="hidden @md:inline">Draw together</span>
              <span className="sr-only @md:hidden">Draw together</span>
            </button>
            <BarDivider />
            <DropdownMenu>
              <DropdownMenuTrigger className={barButton("primary")}><PiDownloadSimple className="size-4" />Export</DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => void download("png")}>PNG image</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void download("svg")}>SVG image</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void download("board")}>Board file (.json)</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => fileInput.current?.click()}><PiFolderOpen className="size-4" />Open board file…</DropdownMenuItem>
                <DropdownMenuItem onSelect={clearAll} disabled={!items.length}><PiTrash className="size-4" />Clear board</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>}
        />
      }
    >
      <input ref={fileInput} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openFile(file) }} />
      <section aria-label="Board" className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={stageRef}
          data-testid="whiteboard-stage"
          className="absolute inset-0 touch-none select-none"
          style={{
            cursor: cursorFor,
            backgroundColor: BOARD_BACKGROUND[theme],
            backgroundImage: `radial-gradient(${theme === "dark" ? "rgb(255 255 255 / 0.09)" : "rgb(0 0 0 / 0.11)"} ${Math.max(0.8, camera.zoom)}px, transparent 0)`,
            backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`,
            backgroundPosition: `${camera.x}px ${camera.y}px`,
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => sendCursor(null)}
          onDoubleClick={onDoubleClick}
        >
          <svg className="absolute inset-0 size-full" role="img" aria-label={`Whiteboard with ${items.length} ${items.length === 1 ? "item" : "items"}`}>
            <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}>
              {items.map((element) => (
                <ElementView key={element.id} element={element} theme={theme} faded={erasing?.has(element.id)} hideText={editing?.id === element.id} />
              ))}
              {selected.map((element) => {
                const box = bounds(element)
                return <rect key={element.id} x={box.x - 4 / camera.zoom} y={box.y - 4 / camera.zoom} width={box.w + 8 / camera.zoom} height={box.h + 8 / camera.zoom}
                  fill="none" stroke="#3b82f6" strokeWidth={1 / camera.zoom} strokeDasharray={selected.length > 1 ? `${4 / camera.zoom} ${3 / camera.zoom}` : undefined} pointerEvents="none" />
              })}
              {selectionBox && tool === "select" && !editing && !(drag?.kind === "move" && drag.moved) && (
                <g pointerEvents="none" data-testid="selection-handles">
                  {selected.length > 1 && <rect x={selectionBox.x} y={selectionBox.y} width={selectionBox.w} height={selectionBox.h} fill="none" stroke="#3b82f6" strokeWidth={1 / camera.zoom} />}
                  {([[selectionBox.x, selectionBox.y], [selectionBox.x + selectionBox.w, selectionBox.y], [selectionBox.x, selectionBox.y + selectionBox.h], [selectionBox.x + selectionBox.w, selectionBox.y + selectionBox.h]] as const).map(([x, y], index) => (
                    <rect key={index} x={x - handle / 2} y={y - handle / 2} width={handle} height={handle} rx={2 / camera.zoom} fill={BOARD_BACKGROUND[theme]} stroke="#3b82f6" strokeWidth={1.5 / camera.zoom} />
                  ))}
                </g>
              )}
              {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="rgb(59 130 246 / 0.08)" stroke="#3b82f6" strokeWidth={1 / camera.zoom} pointerEvents="none" />}
              {laser.trails.map(([who, trail]) => (
                <g key={who} pointerEvents="none" strokeLinecap="round" strokeLinejoin="round" fill="none" data-testid="laser-trail">
                  {trailStrokes(trail, laser.now).map((stroke, index) => (
                    <React.Fragment key={index}>
                      {/* A soft glow under the whole stroke (one path, so it's even), then a core that thins and fades
                          toward the tail. The core's pieces have flat ends, so where they meet nothing doubles up. */}
                      <polyline points={stroke.map((point) => `${point.x},${point.y}`).join(" ")} stroke="#ff3b30" strokeOpacity={0.16} strokeWidth={11 / camera.zoom} />
                      {stroke.slice(1).map((point, piece) => (
                        <line key={piece} x1={stroke[piece].x} y1={stroke[piece].y} x2={point.x} y2={point.y} strokeLinecap="butt"
                          stroke={theme === "dark" ? "#ff6b61" : "#ff3b30"} strokeOpacity={point.alpha} strokeWidth={(4 * (0.35 + point.alpha * 0.65)) / camera.zoom} />
                      ))}
                      <circle cx={stroke[stroke.length - 1].x} cy={stroke[stroke.length - 1].y} r={2.6 / camera.zoom} fill={theme === "dark" ? "#ff6b61" : "#ff3b30"} fillOpacity={stroke[stroke.length - 1].alpha} />
                    </React.Fragment>
                  ))}
                </g>
              ))}
            </g>
          </svg>

          {/* Other people's pointers, drawn at screen size. */}
          {people.map((person) => {
            const at = cursors[person.id]
            if (!at) return null
            return (
              <div key={person.id} className="pointer-events-none absolute top-0 left-0 transition-transform duration-75 ease-linear" style={{ transform: `translate(${at.x * camera.zoom + camera.x}px, ${at.y * camera.zoom + camera.y}px)` }} data-testid="peer-cursor">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M1 1l5.5 13 2-5.5 5.5-2z" fill={personColor(person.hue)} stroke="white" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                <span className="ml-3 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-white shadow-sm" style={{ background: personColor(person.hue) }}>{person.name}</span>
              </div>
            )
          })}

          {editingElement && (editingElement.type === "text" || editingElement.type === "note") && (
            <TextEditor
              element={editingElement}
              camera={camera}
              theme={theme}
              onChange={(text) => write([{ ...editingElement, text }], { final: false })}
              onDone={finishEditing}
            />
          )}

          {loaded && !items.length && !editing && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-xs text-center">
                <p className="text-[15px] font-semibold tracking-tight text-foreground/70">Your board is empty</p>
                <p className="mt-1.5 text-[12px] leading-5 text-muted-foreground">Pick a tool above and draw. Double-click to write. Everything stays in this browser unless you draw together.</p>
              </div>
            </div>
          )}
        </div>

        <LivePill state={live} onOpen={() => setLiveOpen(true)} />

        {showStyle && (
          <button type="button" onClick={() => setStyleOpen((open) => !open)} aria-expanded={styleOpen} aria-label="Colour and stroke"
            className="absolute top-3 left-3 flex size-11 items-center justify-center rounded-xl border border-border/70 bg-popover/90 shadow-lg backdrop-blur-md outline-none focus-visible:ring-2 focus-visible:ring-ring @2xl:hidden">
            <span className="size-5 rounded-full ring-2 ring-foreground/15" style={{ background: onlyNotes ? NOTE_PAPER[shown.noteColor] : PALETTE[theme][shown.color] }} />
          </button>
        )}
        {showStyle && (
          <div role="group" aria-label="Style" className={cn("absolute top-3 left-3 w-[176px] flex-col gap-3 rounded-2xl border border-border/70 bg-popover/90 p-3 shadow-lg backdrop-blur-md @2xl:flex",
            styleOpen ? "top-16 flex @2xl:top-3" : "hidden")}>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{onlyNotes ? "Note colour" : "Colour"}</p>
              <div className="grid grid-cols-4 gap-1.5">
                {COLORS.map((color) => {
                  const chosen = onlyNotes ? shown.noteColor === color : shown.color === color
                  return (
                    <button key={color} type="button" aria-label={COLOR_NAMES[color]} aria-pressed={chosen} title={COLOR_NAMES[color]}
                      onClick={() => restyle(onlyNotes ? { noteColor: color } : { color, ...(hasNotes ? { noteColor: color } : {}) })}
                      className={cn("size-8 rounded-lg outline-none ring-offset-2 ring-offset-popover focus-visible:ring-2 focus-visible:ring-ring", chosen && "ring-2 ring-foreground/70")}
                      style={{ background: onlyNotes ? NOTE_PAPER[color] : PALETTE[theme][color] }} />
                  )
                })}
              </div>
            </div>
            {hasStroke && (
              <Choice label="Stroke" options={WIDTHS.map((width) => ({ value: width, label: WIDTH_NAMES[width], visual: <span className="w-5 rounded-full bg-current" style={{ height: Math.max(1.5, width / 2) }} /> }))}
                value={shown.width} onChange={(width) => restyle({ width })} />
            )}
            {hasFill && (
              <Choice label="Fill" options={FILLS.map((fill) => ({ value: fill, label: FILL_NAMES[fill], visual: <span className={cn("size-3.5 rounded-[4px] border-[1.5px] border-current", fill === "tint" && "bg-current/30", fill === "solid" && "bg-current")} /> }))}
                value={shown.fill} onChange={(fill) => restyle({ fill })} />
            )}
            {hasText && (
              <Choice label="Text size" options={FONT_SIZES.map((size) => ({ value: size, label: `Size ${SIZE_NAMES[size]}`, visual: <span className="text-[11px] font-semibold">{SIZE_NAMES[size]}</span> }))}
                value={shown.size} onChange={(size) => restyle({ size })} />
            )}
            {selected.length > 0 && (
              <button type="button" onClick={deleteSelection} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border text-[12px] font-medium text-muted-foreground outline-none hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <PiTrash className="size-3.5" />Delete {selected.length > 1 ? `${selected.length} items` : ""}
              </button>
            )}
          </div>
        )}

        <div className="absolute bottom-3 left-3 flex items-center gap-0.5 rounded-xl border border-border/70 bg-popover/90 p-0.5 shadow-md backdrop-blur-md">
          <button type="button" className={barButton()} onClick={() => zoomAt(camera.zoom / 1.2)} aria-label="Zoom out" title="Zoom out (Ctrl −)"><PiMinus className="size-4" /></button>
          <button type="button" className={cn(barButton(), "min-w-14 tabular-nums")} onClick={() => zoomAt(1)} aria-label="Reset zoom" title="Reset zoom (Ctrl 0)" data-testid="zoom-level">{Math.round(camera.zoom * 100)}%</button>
          <button type="button" className={barButton()} onClick={() => zoomAt(camera.zoom * 1.2)} aria-label="Zoom in" title="Zoom in (Ctrl +)"><PiPlus className="size-4" /></button>
          <button type="button" className={barButton()} onClick={() => fit()} aria-label="Fit to content" title="Fit to content (Shift 1)"><PiCornersOut className="size-4" /></button>
          <span className="mx-0.5 hidden h-5 w-px bg-border @2xl:block" aria-hidden="true" />
          <button type="button" className={cn(barButton(), "hidden @2xl:inline-flex")} onClick={() => setHelpOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><PiKeyboard className="size-4" /></button>
        </div>
      </section>

      <LiveDialog open={liveOpen} onOpenChange={setLiveOpen} state={live}
        name={name} onName={writeName} canFind={(id) => Boolean(cursors[id])} onFind={findPerson}
        onStart={() => void startLive(createRoomCode(), "host")}
        onLeave={leaveLive} />
      <JoinDialog code={joinCode} name={name} onName={writeName} onJoin={joinFromLink} onDecline={() => { setJoinCode(null); clearJoinHash() }} />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </EditorFrame>
  )
}

const subscribeNothing = () => () => {}

function without<T>(record: Record<string, T>, key: string) {
  const next = { ...record }
  delete next[key]
  return next
}

/** Drops the #join= code from the address bar, so a reload doesn't ask again. */
function clearJoinHash() {
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)
}

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string; visual: React.ReactNode }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{label}</p>
      <div className="grid gap-0.5 rounded-[10px] bg-foreground/[0.045] p-[3px] ring-1 ring-inset ring-border/60" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button key={String(option.value)} type="button" aria-label={option.label} aria-pressed={value === option.value} title={option.label} onClick={() => onChange(option.value)}
            className={cn("flex h-7 items-center justify-center rounded-[7px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              value === option.value && "bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_var(--border)] dark:bg-foreground/[0.11]")}>
            {option.visual}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Typing into a text box or sticky note, laid over it at the board's zoom. */
function TextEditor({ element, camera, theme, onChange, onDone }: {
  element: Element & { type: "text" | "note" }
  camera: Camera
  theme: Theme
  onChange: (text: string) => void
  onDone: () => void
}) {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => {
    const field = ref.current
    if (!field) return
    const focus = () => {
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
    }
    focus()
    // Once more after the click that opened it has finished, in case it moved focus.
    const frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
  }, [])
  const note = element.type === "note"
  const box = note ? { x: element.x, y: element.y, w: element.w, h: element.h } : textBox({ ...element, text: element.text || " " })
  const pad = note ? 14 : 0
  const size = element.size * camera.zoom
  return (
    <textarea
      ref={ref}
      aria-label={note ? "Note text" : "Text"}
      value={element.text}
      maxLength={LIMITS.text}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
          event.preventDefault()
          onDone()
        }
      }}
      className="absolute resize-none overflow-hidden border-none bg-transparent p-0 outline-none"
      style={{
        left: box.x * camera.zoom + camera.x + pad * camera.zoom,
        top: box.y * camera.zoom + camera.y + pad * camera.zoom,
        width: Math.max(note ? box.w - pad * 2 : box.w + element.size, 8) * camera.zoom,
        height: Math.max(box.h - pad * 2, element.size * 1.25) * camera.zoom + (note ? 0 : size * 1.25),
        fontFamily: FONT_FAMILY,
        fontSize: size,
        lineHeight: 1.25,
        color: note ? NOTE_TEXT : PALETTE[theme][element.color],
        caretColor: note ? NOTE_TEXT : PALETTE[theme][element.color],
        whiteSpace: note ? "pre-wrap" : "pre",
      }}
    />
  )
}

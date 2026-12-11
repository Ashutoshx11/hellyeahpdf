"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import { PiList as Menu, PiMagnifyingGlass as Search, PiSidebarSimple as PanelLeft } from "react-icons/pi"

import { AppSidebar } from "@/components/workspace/app-sidebar"
import { BackgroundGradient } from "@/components/graphics/background-gradient"
import { CornerDecorator } from "@/components/graphics/corner-decorator"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { CommandPalette } from "@/components/workspace/command-palette"
import { StarTool } from "@/components/workspace/star-tool"
import { StudioRail } from "@/components/workspace/studio-rail"
import { DownloadNamePrompt } from "@/components/workspace/download-name-prompt"
import { InstallAppButton, InstallGuide } from "@/components/workspace/install-app"
import { useIsShellDrawer } from "@/hooks/use-mobile"
import { handOffFile } from "@/lib/workspace/open-file"

const RAIL_WIDTH = 56
// Wide enough that every label reads in full (long ones wrap to two lines) even at 150% browser zoom.
const SIDEBAR_MIN = 240
const SIDEBAR_MAX = 420
const SIDEBAR_DEFAULT = 260
const SIDEBAR_STORAGE_KEY = "sidebar-width"
/** Full editors open with the studio sidebar folded away so the canvas gets the room; Ctrl+B still brings it back. */
const EDITOR_PATHS = new Set(["/design", "/tools/design-editor", "/tools/screen-recorder", "/tools/device-mockups", "/tools/workflow-builder", "/tools/video-editor", "/tools/podcast-editor", "/tools/image-editor", "/tools/whiteboard"])
const EASE = "duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"

function getSavedWidth(): number {
  try {
    const n = parseInt(localStorage.getItem(SIDEBAR_STORAGE_KEY) ?? "", 10)
    if (!isNaN(n) && n >= SIDEBAR_MIN && n <= SIDEBAR_MAX) return n
  } catch {}
  return SIDEBAR_DEFAULT
}

/**
 * The app frame: a studio rail, the sidebar for the studio you're in, and the page. Ctrl+B hides the
 * sidebar, Ctrl+Shift+B hides both for focus, and Ctrl+K opens search from anywhere.
 */
export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  // Below the dock breakpoint (phones, tablets, laptops zoomed to 125–150%) navigation is a drawer.
  const isMobile = useIsShellDrawer()
  const router = useRouter()
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false)
  const pathname = usePathname()
  const isEditor = EDITOR_PATHS.has(pathname)
  const [pageSidebarOpen, setPageSidebarOpen] = React.useState(true)
  const [editorSidebarOpen, setEditorSidebarOpen] = React.useState(false)
  const sidebarOpen = isEditor ? editorSidebarOpen : pageSidebarOpen
  const setSidebarOpen = isEditor ? setEditorSidebarOpen : setPageSidebarOpen
  const [focusMode, setFocusMode] = React.useState(false)
  const [paletteOpen, setPaletteOpen] = React.useState(false)
  const [sidebarWidth, setSidebarWidth] = React.useState(SIDEBAR_DEFAULT)
  const [isResizing, setIsResizing] = React.useState(false)
  const latestWidthRef = React.useRef(SIDEBAR_DEFAULT)
  const controlsRef = React.useRef<HTMLDivElement>(null)
  const [controlsWidth, setControlsWidth] = React.useState<number>()
  const [scrolled, setScrolled] = React.useState(false)

  // The corner tab is cut to fit the top-right buttons, which change from page to page (tools add a star).
  React.useEffect(() => {
    const element = controlsRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setControlsWidth(element.offsetWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // A file dropped where no drop zone takes it would make the browser open it in this tab, leaving the app and
  // whatever is in progress. Drop zones handle (and cancel) their own events first; a file drag nothing took is
  // refused here, so the cursor shows "no drop" and nothing happens.
  React.useEffect(() => {
    const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false
    const refuse = (event: DragEvent) => {
      if (event.defaultPrevented || !isFileDrag(event)) return
      event.preventDefault()
      if (event.type === "dragover" && event.dataTransfer) event.dataTransfer.dropEffect = "none"
    }
    window.addEventListener("dragover", refuse)
    window.addEventListener("drop", refuse)
    return () => {
      window.removeEventListener("dragover", refuse)
      window.removeEventListener("drop", refuse)
    }
  }, [])

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedWidth = getSavedWidth()
      latestWidthRef.current = savedWidth
      setSidebarWidth(savedWidth)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) return setMobileNavOpen((open) => !open)
    if (focusMode) {
      setFocusMode(false)
      setSidebarOpen(true)
    } else setSidebarOpen((open) => !open)
  }, [isMobile, focusMode, setSidebarOpen])

  const toggleFocus = React.useCallback(() => {
    if (isMobile) return setMobileNavOpen(false)
    setFocusMode((on) => !on)
  }, [isMobile])

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "k") {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && key === "b") {
        event.preventDefault()
        if (event.shiftKey) toggleFocus()
        else toggleSidebar()
      } else if (event.key === "Escape") setMobileNavOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggleSidebar, toggleFocus])

  const handleResizeStart = React.useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizing(true)
    const startX = e.clientX
    const startWidth = latestWidthRef.current

    function onMouseMove(ev: MouseEvent) {
      const newWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + ev.clientX - startX))
      latestWidthRef.current = newWidth
      setSidebarWidth(newWidth)
    }
    function onMouseUp() {
      setIsResizing(false)
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
      try { localStorage.setItem(SIDEBAR_STORAGE_KEY, String(latestWidthRef.current)) } catch {}
    }
    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
  }, [])

  const setWidth = React.useCallback((width: number) => {
    latestWidthRef.current = width
    setSidebarWidth(width)
    try { localStorage.setItem(SIDEBAR_STORAGE_KEY, String(width)) } catch {}
  }, [])

  // The keyboard can resize too: arrows step, Home and End jump to the limits.
  const handleResizeKey = (event: React.KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: latestWidthRef.current - 16, ArrowRight: latestWidthRef.current + 16, Home: SIDEBAR_MIN, End: SIDEBAR_MAX }
    if (!(event.key in steps)) return
    event.preventDefault()
    setWidth(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, steps[event.key])))
  }

  const railVisible = !focusMode
  const desktopSidebarOpen = sidebarOpen && !focusMode
  // The floating button is the only way back when navigation is hidden: the drawer on phones, focus mode on desktop.
  const floatingVisible = isMobile ? !mobileNavOpen : focusMode
  // The page sits in a frame (a gap above, a rounded corner, a tab for the corner buttons) only beside the open sidebar.
  // With the sidebar closed it runs flush to the top beside the rail, as a chat app does, and the buttons float in a pill.
  const framed = desktopSidebarOpen
  const cornerPill = isMobile ? floatingVisible : !framed
  const closeMobileNav = React.useCallback(() => setMobileNavOpen(false), [])
  const openFile = React.useCallback(() => fileInputRef.current?.click(), [])

  // Opening or closing the sidebar animates its width, which would resize the page under it on every frame and make
  // every card, grid and editor lay out again 18 times in 300 ms. Instead the page takes its final width at once, in
  // the frame the slide starts, and the moving edge simply covers or uncovers it; the page lays out one time.
  const shellRef = React.useRef<HTMLDivElement>(null)
  const scrollerRef = React.useRef<HTMLDivElement>(null)
  const surfaceRef = React.useRef<HTMLDivElement>(null)
  const lastLayout = React.useRef<string | null>(null)
  const releaseTimer = React.useRef<number | undefined>(undefined)
  React.useLayoutEffect(() => {
    const layout = `${railVisible}:${desktopSidebarOpen}`
    const previous = lastLayout.current
    lastLayout.current = layout
    const shell = shellRef.current
    const scroller = scrollerRef.current
    if (previous === null || previous === layout || isMobile || !shell || !scroller) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const width = shell.clientWidth - (railVisible ? RAIL_WIDTH : 0) - (desktopSidebarOpen ? sidebarWidth : 0)
    if (width <= 0) return
    scroller.style.right = "auto"
    scroller.style.width = `${width}px`
    scroller.style.overflowX = "clip"
    // On its own layer while the edge moves, the page is moved, not repainted, each frame. Not while something in it
    // is fixed to the window (an open dialog, a full-screen editor), which a layer would pin to the page instead.
    const layered = !scroller.querySelector('[role="dialog"], [data-fullscreen], [aria-modal="true"]')
    if (layered) {
      scroller.style.willChange = "transform"
      surfaceRef.current?.style.setProperty("will-change", "transform")
    }
    window.clearTimeout(releaseTimer.current)
    releaseTimer.current = window.setTimeout(() => {
      for (const property of ["right", "width", "overflow-x", "will-change"]) scroller.style.removeProperty(property)
      surfaceRef.current?.style.removeProperty("will-change")
    }, 340)
  }, [railVisible, desktopSidebarOpen, isMobile, sidebarWidth])
  React.useEffect(() => () => window.clearTimeout(releaseTimer.current), [])

  return (
    <div ref={shellRef} className="relative flex h-svh w-full overflow-hidden">
      {/* The first Tab stop: keyboard users can jump past the rail and sidebar. Focus moves without touching the
          URL's #, which some pages use (a P2P share link's #join=). */}
      <a
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById("main-content")?.focus()
        }}
        className="fixed top-3 left-3 z-[100] -translate-y-20 rounded-lg border border-border bg-background px-3.5 py-2 text-[13px] font-medium text-foreground shadow-md outline-none focus-visible:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring"
      >
        Skip to content
      </a>
      <BackgroundGradient />

      {floatingVisible && (
        <div className="workspace-floating pill-in fixed top-3.5 left-3.5 z-[60] flex items-center gap-0.5 rounded-lg border border-border/60 bg-background/80 p-0.5 shadow-xs backdrop-blur-md dark:bg-card/75">
          <button
            type="button"
            onClick={() => (isMobile ? setMobileNavOpen(true) : setFocusMode(false))}
            aria-label={isMobile ? "Open navigation" : "Show navigation"}
            title={isMobile ? undefined : "Show navigation (Ctrl Shift B)"}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-muted/50 active:scale-90 motion-reduce:transform-none"
          >
            {isMobile ? <Menu className="size-4" aria-hidden="true" /> : <PanelLeft className="size-4" aria-hidden="true" />}
          </button>
          {/* Search stays one click away while navigation is hidden, as in the collapsed sidebar of a chat app. */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search tools"
            title="Search (Ctrl K)"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-muted/50 active:scale-90 motion-reduce:transform-none"
          >
            <Search className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* While the phone drawer is open these fade out and drop under its scrim (z-40), like the top-left buttons. */}
      <div className={`workspace-corner fixed top-3.5 right-3.5 flex items-center transition-opacity ${EASE} ${mobileNavOpen ? "pointer-events-none z-30 opacity-0 dock:pointer-events-auto dock:z-50 dock:opacity-100" : "z-50"}`}>
        <div ref={controlsRef} className={`flex items-center gap-0.5 transition-all ${EASE} ${cornerPill ? "rounded-lg border border-border/60 bg-background/80 p-0.5 shadow-xs backdrop-blur-md dark:bg-card/75" : "bg-transparent p-0"}`}>
          <InstallAppButton />
          <StarTool />
          <ThemeToggle />
        </div>
      </div>
      <DownloadNamePrompt />
      <InstallGuide />
      {/* Mounted only while open, so every search starts empty. */}
      {paletteOpen && (
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onToggleSidebar={toggleSidebar}
          onToggleFocus={toggleFocus}
          onOpenFile={openFile}
        />
      )}
      {/* A PDF picked from search opens in the editor, the one tool that can do a bit of everything. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (!file) return
          handOffFile(file)
          router.push("/tools/edit-pdf")
        }}
      />

      {/* Below the dock breakpoint: rail and sidebar slide in together as one drawer. */}
      <button
        type="button"
        aria-label="Close navigation"
        tabIndex={mobileNavOpen ? 0 : -1}
        className={`fixed inset-0 z-40 bg-black/50 transition-opacity ${EASE} dock:hidden ${mobileNavOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={closeMobileNav}
      />
      <div
        className={`workspace-sidebar fixed inset-y-0 left-0 z-50 flex h-svh bg-sidebar transition-[transform,opacity] ${EASE} dock:hidden ${mobileNavOpen ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-full opacity-0"}`}
        inert={!mobileNavOpen || undefined}
      >
        {isMobile && (
          <>
            <StudioRail sidebarOpen onToggleSidebar={closeMobileNav} onOpenPalette={() => { closeMobileNav(); setPaletteOpen(true) }} onNavigate={closeMobileNav} />
            <AppSidebar isOpen={mobileNavOpen} isMobile onClose={closeMobileNav} />
          </>
        )}
      </div>

      {/* From the dock breakpoint: the rail, then the resizable sidebar. */}
      {!isMobile && (
        <>
          <div className={`workspace-sidebar workspace-rail relative z-10 hidden shrink-0 overflow-hidden dock:block transition-[width] will-change-[width] ${EASE}`} style={{ width: railVisible ? RAIL_WIDTH : 0 }} inert={!railVisible || undefined}>
            <StudioRail sidebarOpen={desktopSidebarOpen} onToggleSidebar={toggleSidebar} onOpenPalette={() => setPaletteOpen(true)} />
          </div>
          <div className={`relative z-10 hidden shrink-0 overflow-hidden dock:block ${isResizing ? "" : `transition-[width] will-change-[width] ${EASE}`}`} style={{ width: desktopSidebarOpen ? sidebarWidth : 0 }}>
            <AppSidebar isOpen={desktopSidebarOpen} onClose={() => setSidebarOpen(false)} sidebarWidth={sidebarWidth} />
            {desktopSidebarOpen && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize sidebar"
                aria-valuemin={SIDEBAR_MIN}
                aria-valuemax={SIDEBAR_MAX}
                aria-valuenow={sidebarWidth}
                tabIndex={0}
                onMouseDown={handleResizeStart}
                onDoubleClick={() => setWidth(SIDEBAR_DEFAULT)}
                onKeyDown={handleResizeKey}
                className={`fixed top-0 z-[52] hidden h-full w-1 cursor-col-resize select-none outline-none focus-visible:bg-primary/40 dock:block ${isResizing ? "bg-primary/30" : "bg-transparent hover:bg-primary/20"}`}
                style={{ left: RAIL_WIDTH + sidebarWidth }}
              >
                <div className="absolute inset-y-0 -right-1 -left-1" />
              </div>
            )}
          </div>
        </>
      )}

      <div className="relative z-10 min-w-0 flex-1">
        <main className="relative flex h-full w-full flex-col overflow-hidden">
          <div
            ref={surfaceRef}
            data-sidebar-open={framed}
            className={`workspace-main-surface chat-surface absolute inset-0 overflow-hidden bg-fixed transition-[transform,border-radius,border-color] ${EASE} dock:border-t dock:border-l ${framed ? "dock:translate-y-3.5 dock:rounded-tl-xl" : "dock:translate-y-0 dock:rounded-tl-none"}`}
          >
            <div className={`bg-noise absolute inset-0 bg-fixed [background-position:right_bottom] transition-all duration-[250ms] ${framed ? "dock:-top-3.5" : "dock:top-0"}`} />
          </div>

          <CornerDecorator isOpen={framed} controlsWidth={controlsWidth} />
          {/* Once the page scrolls, content fades into the surface just under the top-right tab instead of sliding
              beneath it and looking clipped. A painted strip, not a mask, so overlays inside the page are never cut. */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-3.5 right-0 z-30 hidden h-14 transition-opacity duration-200 dock:block ${scrolled && framed ? "opacity-100" : "opacity-0"}`}
            style={{ width: (controlsWidth ?? 58) + 200, background: "linear-gradient(to bottom, var(--chat-background) 50%, transparent)", maskImage: "linear-gradient(to right, transparent, #000 120px)", WebkitMaskImage: "linear-gradient(to right, transparent, #000 120px)" }}
          />

          {/* When the floating button sits over this corner, push the page down to clear it. */}
          <div
            ref={scrollerRef}
            id="main-content"
            tabIndex={-1}
            className={`no-scrollbar absolute inset-0 overflow-y-auto outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-[margin,padding] ${EASE} ${framed ? "dock:mt-4" : "mt-0"} ${floatingVisible ? "pt-12" : "pt-0"}`}
            onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}

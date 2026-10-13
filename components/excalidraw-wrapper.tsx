"use client"

import { useEffect, useState } from "react"
import { Excalidraw, MainMenu, WelcomeScreen } from "@excalidraw/excalidraw"
import "@excalidraw/excalidraw/index.css"
import "./excalidraw-overrides.css"

interface ExcalidrawWrapperProps {
  roomId: string
}

export default function ExcalidrawWrapper({ roomId }: ExcalidrawWrapperProps) {
  const [theme, setTheme] = useState<"light" | "dark">("dark")

  useEffect(() => {
    // Detect theme from document class
    const isDark = document.documentElement.classList.contains("dark")
    setTheme(isDark ? "dark" : "light")

    // Watch for theme changes
    const observer = new MutationObserver(() => {
      const isDark = document.documentElement.classList.contains("dark")
      setTheme(isDark ? "dark" : "light")
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })

    return () => observer.disconnect()
  }, [])

  return (
    <div className="excalidraw-container h-full w-full min-h-[500px]">
      <Excalidraw
        theme={theme}
        name={`Room: ${roomId}`}
        UIOptions={{
          canvasActions: {
            toggleTheme: true,
            export: {
              saveFileToDisk: true,
            },
          },
        }}
        langCode="en"
        autoFocus={true}
      >
        <MainMenu>
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.SaveToActiveFile />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.ToggleTheme />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        <WelcomeScreen>
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Logo />
            <WelcomeScreen.Center.Heading>
              Room: {roomId}
            </WelcomeScreen.Center.Heading>
            <WelcomeScreen.Center.Menu>
              <WelcomeScreen.Center.MenuItemLoadScene />
              <WelcomeScreen.Center.MenuItemHelp />
            </WelcomeScreen.Center.Menu>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
  )
}

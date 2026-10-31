// The editor's colours, matched to the app's neutral tokens in app/globals.css (BentoPDF does the same).
export const editorTheme = {
  light: {
    background: { app: "#f0f0f0", surface: "#ffffff", surfaceAlt: "#f5f5f5", elevated: "#ffffff", input: "#f5f5f5" },
    foreground: { primary: "#121212", secondary: "#4d4d4d", muted: "#737373" },
    border: { default: "#d6d6d6", subtle: "#e5e5e5", strong: "#a3a3a3" },
    accent: { primary: "#141414", primaryHover: "#2b2b2b", primaryActive: "#000000", primaryLight: "#e8e8e8", primaryForeground: "#ffffff" },
    interactive: { hover: "#ededed", active: "#e3e3e3", selected: "#e8e8e8", focus: "#141414", focusRing: "#a3a3a3" },
  },
  dark: {
    background: { app: "#0d0d0d", surface: "#121212", surfaceAlt: "#1c1c1c", elevated: "#161616", input: "#1c1c1c" },
    foreground: { primary: "#f7f7f7", secondary: "#bdbdbd", muted: "#8a8a8a" },
    border: { default: "#262626", subtle: "#1f1f1f", strong: "#3d3d3d" },
    accent: { primary: "#f5f5f5", primaryHover: "#e0e0e0", primaryActive: "#ffffff", primaryLight: "#2a2a2a", primaryForeground: "#141414" },
    interactive: { hover: "#1f1f1f", active: "#262626", selected: "#2a2a2a", focus: "#f5f5f5", focusRing: "#4a4a4a" },
  },
}
